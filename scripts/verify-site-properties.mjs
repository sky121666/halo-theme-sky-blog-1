import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import daisyuiPalettes from "daisyui/theme/object";
import ts from "typescript";
import { createTaskSignal, resolveTaskError } from "../src/apps/links/format.js";
import { MANAGED_QUERY_KEYS } from "../src/apps/links/history.js";
import { fetchAnnualPublicPosts, localDateKey } from "../src/common/js/article-heatmap-data.js";
import { onlineStats } from "../src/common/js/online-stats.js";
import { createDesktopMenu } from "../src/common/js/alpine/navigation-controllers.js";
import { degToDir, welcomeWeatherCard } from "../src/common/js/alpine/weather-card.js";
import { collectionCanonical } from "../src/common/js/collection-canonical.js";
import { decorateExternalLinks } from "../src/common/js/external-links.js";
import { resolveThemeUrl } from "../src/common/js/navigation-policy.js";
import { registerSteamCard } from "../src/common/js/widget-components.js";
import { stepStickySidebar } from "../src/common/js/sticky-sidebar.js";
import { createPrefixedTtlCache, readTtlCache, removeCacheKey, writeTtlCache } from "../src/common/js/ttl-cache.js";
import {
  WEATHER_STYLES,
  WEATHER_TYPES,
  WEATHER_WORLD_MODES,
  computeMoonPhase,
  computeSeasonState,
  computeSolarWindow,
  defaultWeatherType,
  estimateLatitudeFromTimezone,
  isValidWeatherType,
  normalizeWeatherBg,
  parseAtmosphereTarget,
  resolveEffectiveHour,
  resolveInitialWeatherState,
  resolveWeatherDebugParams,
  resolveWeatherPreviewParam,
  resolveWeatherSource,
  resolveWeatherStyle,
  resolveWeatherWorldMode,
  resolveWidgetWeatherType,
  resolveWorldDna,
} from "../src/pages/index/weather-state.js";
import { validateUrl as validateMomentUrl } from "../src/pages/moments/moment-publish.js";
import { countNonScalarYamlAliases } from "./lib/yaml-aliases.mjs";
import { createRng, isSafeWebUrl, readText, rel, resolveSeed, ROOT, sliceBetween, walk } from "./lib/test-helpers.mjs";
import { pluginContracts } from "./plugin-contracts.mjs";

const SEED = resolveSeed(0x517e2026);
const htmlTemplates = () => walk("templates", (p) => p.endsWith(".html") && !p.includes("/assets/"));

const STORAGE_ROOTS = new Set(["localStorage", "sessionStorage"]);
const GLOBAL_ROOTS = new Set(["window", "globalThis", "self"]);
const JSON_ROOTS = new Set(["JSON"]);

function scriptKindFor(filePath) {
  return filePath.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
}

function unwrapExpr(node) {
  let current = node;
  while (
    current &&
    (ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isTypeAssertionExpression(current))
  ) {
    current = current.expression;
  }
  return current;
}

function staticPropName(expr) {
  const node = unwrapExpr(expr);
  if (!node) return null;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node)) {
    const arg = unwrapExpr(node.argumentExpression);
    if (arg && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) {
      return arg.text;
    }
  }
  return null;
}

function hasStaticModifier(node) {
  return Boolean(ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword));
}

function propertyKeyText(nameNode) {
  if (!nameNode) return null;
  if (ts.isIdentifier(nameNode)) return nameNode.text;
  if (ts.isStringLiteral(nameNode) || ts.isNoSubstitutionTemplateLiteral(nameNode)) return nameNode.text;
  if (ts.isComputedPropertyName(nameNode)) {
    const inner = unwrapExpr(nameNode.expression);
    if (inner && (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner))) return inner.text;
  }
  return null;
}

function isTypeOnlyPosition(node) {
  let current = node;
  while (current.parent) {
    const parent = current.parent;
    if (ts.isTypeNode(parent) || ts.isTypeAliasDeclaration(parent) || ts.isInterfaceDeclaration(parent)) {
      return true;
    }
    if (ts.isTypeOfExpression(parent) || ts.isExpressionWithTypeArguments(parent)) {
      return false;
    }
    current = parent;
  }
  return false;
}

function isDeclarationOrNonValueIdent(node) {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (ts.isBindingElement(parent) && (parent.propertyName === node || parent.name === node)) return true;
  if (
    (ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isEnumDeclaration(parent) ||
      ts.isEnumMember(parent)) &&
    parent.name === node
  ) {
    return true;
  }
  if (
    ts.isImportSpecifier(parent) ||
    ts.isImportClause(parent) ||
    ts.isNamespaceImport(parent) ||
    ts.isExportSpecifier(parent) ||
    ts.isLabeledStatement(parent) ||
    ts.isBreakOrContinueStatement(parent)
  ) {
    return true;
  }
  return isTypeOnlyPosition(node);
}

function isProtectedByTryCatch(node) {
  let current = node;
  while (current.parent) {
    const parent = current.parent;
    if (ts.isTryStatement(parent) && parent.tryBlock === current && parent.catchClause != null) {
      return true;
    }
    if (ts.isFunctionLike(parent)) return false;
    // 实例类字段初始化器在 new C() 时才执行，不受包裹 class 声明的 try/catch 保护；static 字段随 class 同步求值。
    if (ts.isPropertyDeclaration(parent) && parent.initializer === current && !hasStaticModifier(parent)) {
      return false;
    }
    current = parent;
  }
  return false;
}

function analyzeLexicalAliases(sf) {
  let nextSym = 1;
  const nodeScope = new WeakMap();
  const declSym = new WeakMap();
  const refSym = new WeakMap();
  const paramToBodyEdges = [];
  const makeScope = (parent, isFn, isFnBody = false) => ({
    parent,
    isFn,
    isFnBody,
    bindings: new Map(),
    fnDecls: new Set(),
  });
  const nearestFn = (scope) => {
    let cur = scope;
    while (cur && !cur.isFn) cur = cur.parent;
    return cur || scope;
  };
  const declare = (scope, name, isVar) => {
    const target = isVar ? nearestFn(scope) : scope;
    if (target.bindings.has(name)) return target.bindings.get(name);
    const id = nextSym++;
    target.bindings.set(name, id);
    // ES §10.2.11: 函数体 var 继承同名形参初值，但若同级函数体有提升的 function 声明则会被覆盖（与书写顺序无关）。
    if (isVar && target.isFnBody && target.parent?.bindings.has(name)) {
      paramToBodyEdges.push({ target, name, paramSym: target.parent.bindings.get(name), bodySym: id });
    }
    return id;
  };
  const declareBinding = (scope, nameNode, isVar) => {
    if (!nameNode) return;
    if (ts.isIdentifier(nameNode)) {
      declSym.set(nameNode, declare(scope, nameNode.text, isVar));
    } else if (ts.isObjectBindingPattern(nameNode) || ts.isArrayBindingPattern(nameNode)) {
      for (const el of nameNode.elements) {
        if (!ts.isOmittedExpression(el)) declareBinding(scope, el.name, isVar);
      }
    }
  };
  const rootScope = makeScope(null, true);
  nodeScope.set(sf, rootScope);

  const buildScopes = (node, scope) => {
    let inner = scope;
    if (ts.isFunctionLike(node)) {
      if (ts.isFunctionDeclaration(node) && node.name) {
        if (scope.isFnBody) scope.fnDecls.add(node.name.text);
        declSym.set(node.name, declare(scope, node.name.text, false));
      }
      inner = makeScope(scope, true);
      nodeScope.set(node, inner);
      if (ts.isFunctionExpression(node) && node.name) {
        declSym.set(node.name, declare(inner, node.name.text, false));
      }
      for (const param of node.parameters) declareBinding(inner, param.name, false);
    } else if (ts.isClassDeclaration(node) && node.name) {
      declSym.set(node.name, declare(scope, node.name.text, false));
    } else if (ts.isClassExpression(node) && node.name) {
      inner = makeScope(scope, false);
      nodeScope.set(node, inner);
      declSym.set(node.name, declare(inner, node.name.text, false));
    } else if (ts.isCatchClause(node)) {
      inner = makeScope(scope, false);
      nodeScope.set(node, inner);
      if (node.variableDeclaration) declareBinding(inner, node.variableDeclaration.name, false);
    } else if (ts.isBlock(node)) {
      const isFnBody = Boolean(node.parent && ts.isFunctionLike(node.parent) && node.parent.body === node);
      inner = makeScope(scope, isFnBody, isFnBody);
      nodeScope.set(node, inner);
    } else if (
      ts.isModuleBlock(node) ||
      ts.isCaseBlock(node) ||
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isClassStaticBlockDeclaration(node)
    ) {
      inner = makeScope(scope, ts.isClassStaticBlockDeclaration(node));
      nodeScope.set(node, inner);
    } else if (ts.isVariableDeclarationList(node)) {
      const blockFlags =
        ts.NodeFlags.Let | ts.NodeFlags.Const | ts.NodeFlags.Using | ts.NodeFlags.AwaitUsing;
      const isVar = (node.flags & blockFlags) === 0;
      for (const decl of node.declarations) declareBinding(scope, decl.name, isVar);
    } else if (ts.isImportClause(node)) {
      if (node.name) declSym.set(node.name, declare(scope, node.name.text, false));
      if (node.namedBindings) {
        if (ts.isNamespaceImport(node.namedBindings)) {
          declSym.set(node.namedBindings.name, declare(scope, node.namedBindings.name.text, false));
        } else if (ts.isNamedImports(node.namedBindings)) {
          for (const spec of node.namedBindings.elements) {
            declSym.set(spec.name, declare(scope, spec.name.text, false));
          }
        }
      }
    }
    ts.forEachChild(node, (child) => buildScopes(child, inner));
  };
  buildScopes(sf, rootScope);

  const lookup = (scope, name) => {
    let cur = scope;
    while (cur) {
      if (cur.bindings.has(name)) return cur.bindings.get(name);
      cur = cur.parent;
    }
    return null;
  };
  const resolveRefs = (node, scope) => {
    const active = nodeScope.get(node) || scope;
    if (ts.isIdentifier(node)) refSym.set(node, lookup(active, node.text));
    ts.forEachChild(node, (child) => resolveRefs(child, active));
  };
  resolveRefs(sf, rootScope);

  const tainted = {
    global: new Set(),
    storage: new Set(),
    json: new Set(),
    jsonParse: new Set(),
  };
  const objPropTaint = new Map();
  const addTaint = (sym, kind) => {
    if (sym == null || tainted[kind].has(sym)) return false;
    tainted[kind].add(sym);
    return true;
  };
  const addPropTaint = (sym, key, kind) => {
    if (sym == null || !key) return false;
    let map = objPropTaint.get(sym);
    if (!map) {
      map = new Map();
      objPropTaint.set(sym, map);
    }
    let set = map.get(key);
    if (!set) {
      set = new Set();
      map.set(key, set);
    }
    if (set.has(kind)) return false;
    set.add(kind);
    return true;
  };
  const classifyProp = (baseKinds, prop) => {
    const out = new Set();
    if (!prop) return out;
    if (baseKinds.has("global")) {
      if (GLOBAL_ROOTS.has(prop)) out.add("global");
      if (STORAGE_ROOTS.has(prop)) out.add("storage");
      if (JSON_ROOTS.has(prop)) out.add("json");
    }
    if (baseKinds.has("json") && prop === "parse") out.add("jsonParse");
    return out;
  };
  const collectObjectPropSources = (expr, key, outKinds, outExprs) => {
    const node = unwrapExpr(expr);
    if (!node || !key) return;
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop)) {
          if (propertyKeyText(prop.name) === key) outExprs.push(prop.initializer);
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          if (prop.name.text === key) outExprs.push(prop.name);
        } else if (ts.isSpreadAssignment(prop)) {
          for (const k of classifyProp(classifyExpr(prop.expression), key)) outKinds.add(k);
          collectObjectPropSources(prop.expression, key, outKinds, outExprs);
        }
      }
      return;
    }
    if (ts.isIdentifier(node)) {
      const sym = refSym.get(node) ?? null;
      const stored = sym != null ? objPropTaint.get(sym)?.get(key) : null;
      if (stored) {
        for (const k of stored) outKinds.add(k);
      }
      return;
    }
    if (ts.isConditionalExpression(node)) {
      collectObjectPropSources(node.whenTrue, key, outKinds, outExprs);
      collectObjectPropSources(node.whenFalse, key, outKinds, outExprs);
      return;
    }
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken) {
        collectObjectPropSources(node.left, key, outKinds, outExprs);
        collectObjectPropSources(node.right, key, outKinds, outExprs);
      } else if (
        op === ts.SyntaxKind.AmpersandAmpersandToken ||
        op === ts.SyntaxKind.CommaToken ||
        op === ts.SyntaxKind.EqualsToken
      ) {
        collectObjectPropSources(node.right, key, outKinds, outExprs);
      }
    }
  };
  const recordObjectLiteralProps = (sym, expr) => {
    if (sym == null || !expr) return false;
    const node = unwrapExpr(expr);
    if (!node) return false;
    let changed = false;
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop)) {
          const key = propertyKeyText(prop.name);
          if (!key) continue;
          for (const k of classifyExpr(prop.initializer)) {
            if (addPropTaint(sym, key, k)) changed = true;
          }
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          for (const k of classifyExpr(prop.name)) {
            if (addPropTaint(sym, prop.name.text, k)) changed = true;
          }
        } else if (ts.isSpreadAssignment(prop)) {
          if (recordObjectLiteralProps(sym, prop.expression)) changed = true;
        }
      }
      return changed;
    }
    if (ts.isIdentifier(node)) {
      const srcSym = refSym.get(node) ?? null;
      const srcMap = srcSym != null ? objPropTaint.get(srcSym) : null;
      if (srcMap) {
        for (const [key, set] of srcMap) {
          for (const k of set) {
            if (addPropTaint(sym, key, k)) changed = true;
          }
        }
      }
      return changed;
    }
    if (ts.isConditionalExpression(node)) {
      if (recordObjectLiteralProps(sym, node.whenTrue)) changed = true;
      if (recordObjectLiteralProps(sym, node.whenFalse)) changed = true;
      return changed;
    }
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken) {
        if (recordObjectLiteralProps(sym, node.left)) changed = true;
        if (recordObjectLiteralProps(sym, node.right)) changed = true;
      } else if (
        op === ts.SyntaxKind.AmpersandAmpersandToken ||
        op === ts.SyntaxKind.CommaToken ||
        op === ts.SyntaxKind.EqualsToken
      ) {
        if (recordObjectLiteralProps(sym, node.right)) changed = true;
      }
    }
    return changed;
  };
  const classifyExpr = (expr) => {
    const out = new Set();
    const node = unwrapExpr(expr);
    if (!node) return out;
    if (ts.isIdentifier(node)) {
      const sym = refSym.get(node) ?? null;
      if (sym == null) {
        if (GLOBAL_ROOTS.has(node.text)) out.add("global");
        if (STORAGE_ROOTS.has(node.text)) out.add("storage");
        if (JSON_ROOTS.has(node.text)) out.add("json");
      } else {
        for (const kind of Object.keys(tainted)) {
          if (tainted[kind].has(sym)) out.add(kind);
        }
      }
      return out;
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const prop = staticPropName(node);
      for (const k of classifyProp(classifyExpr(node.expression), prop)) out.add(k);
      if (prop) {
        const subExprs = [];
        collectObjectPropSources(node.expression, prop, out, subExprs);
        for (const se of subExprs) {
          for (const k of classifyExpr(se)) out.add(k);
        }
      }
      return out;
    }
    if (ts.isConditionalExpression(node)) {
      for (const k of classifyExpr(node.whenTrue)) out.add(k);
      for (const k of classifyExpr(node.whenFalse)) out.add(k);
      return out;
    }
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken) {
        for (const k of classifyExpr(node.left)) out.add(k);
        for (const k of classifyExpr(node.right)) out.add(k);
      } else if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.CommaToken) {
        for (const k of classifyExpr(node.right)) out.add(k);
      } else if (op === ts.SyntaxKind.EqualsToken) {
        for (const k of classifyExpr(node.right)) out.add(k);
      }
      return out;
    }
    return out;
  };

  const assignments = [];
  const collectAssignments = (node) => {
    if (ts.isVariableDeclaration(node) && (node.initializer || !ts.isIdentifier(node.name))) {
      assignments.push({ target: node.name, source: node.initializer ?? null, isDecl: true });
    } else if (ts.isParameter(node) && (node.initializer || !ts.isIdentifier(node.name))) {
      assignments.push({ target: node.name, source: node.initializer ?? null, isDecl: true });
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      assignments.push({ target: unwrapExpr(node.left), source: node.right, isDecl: false });
    }
    ts.forEachChild(node, collectAssignments);
  };
  collectAssignments(sf);

  const emptyKinds = new Set();
  const propagatePattern = (target, kinds, isDecl, sourceExpr = null) => {
    let changed = false;
    if (!target) return false;
    const node = isDecl ? target : unwrapExpr(target);
    if (!node) return false;
    if (ts.isIdentifier(node)) {
      const sym = isDecl ? (declSym.get(node) ?? null) : (refSym.get(node) ?? null);
      for (const k of kinds) {
        if (addTaint(sym, k)) changed = true;
      }
      if (sourceExpr && recordObjectLiteralProps(sym, sourceExpr)) changed = true;
      return changed;
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && !isDecl) {
      if (propagatePattern(node.left, kinds, false, sourceExpr)) changed = true;
      if (propagatePattern(node.left, classifyExpr(node.right), false, node.right)) changed = true;
      return changed;
    }
    if (ts.isObjectBindingPattern(node)) {
      for (const el of node.elements) {
        const key = el.propertyName ? propertyKeyText(el.propertyName) : ts.isIdentifier(el.name) ? el.name.text : null;
        const propKinds = classifyProp(kinds, key);
        const propExprs = [];
        if (sourceExpr && key) collectObjectPropSources(sourceExpr, key, propKinds, propExprs);
        if (propagatePattern(el.name, propKinds, true)) changed = true;
        for (const pe of propExprs) {
          if (propagatePattern(el.name, classifyExpr(pe), true, pe)) changed = true;
        }
        if (el.initializer && propagatePattern(el.name, classifyExpr(el.initializer), true, el.initializer)) {
          changed = true;
        }
      }
      return changed;
    }
    if (ts.isArrayBindingPattern(node)) {
      const unwrappedSrc = sourceExpr ? unwrapExpr(sourceExpr) : null;
      const srcElems = unwrappedSrc && ts.isArrayLiteralExpression(unwrappedSrc) ? unwrappedSrc.elements : null;
      for (let idx = 0; idx < node.elements.length; idx += 1) {
        const el = node.elements[idx];
        if (ts.isOmittedExpression(el)) continue;
        const elemExpr = srcElems && !el.dotDotDotToken ? srcElems[idx] : null;
        const elemKinds = elemExpr && !ts.isSpreadElement(elemExpr) ? classifyExpr(elemExpr) : emptyKinds;
        if (propagatePattern(el.name, elemKinds, true, elemExpr)) changed = true;
        if (el.initializer && propagatePattern(el.name, classifyExpr(el.initializer), true, el.initializer)) {
          changed = true;
        }
      }
      return changed;
    }
    if (ts.isObjectLiteralExpression(node) && !isDecl) {
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop)) {
          const key = propertyKeyText(prop.name);
          const propKinds = classifyProp(kinds, key);
          const propExprs = [];
          if (sourceExpr && key) collectObjectPropSources(sourceExpr, key, propKinds, propExprs);
          if (propagatePattern(prop.initializer, propKinds, false)) changed = true;
          for (const pe of propExprs) {
            if (propagatePattern(prop.initializer, classifyExpr(pe), false, pe)) changed = true;
          }
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          const key = prop.name.text;
          const propKinds = classifyProp(kinds, key);
          const propExprs = [];
          if (sourceExpr) collectObjectPropSources(sourceExpr, key, propKinds, propExprs);
          if (propagatePattern(prop.name, propKinds, false)) changed = true;
          for (const pe of propExprs) {
            if (propagatePattern(prop.name, classifyExpr(pe), false, pe)) changed = true;
          }
          if (
            prop.objectAssignmentInitializer &&
            propagatePattern(
              prop.name,
              classifyExpr(prop.objectAssignmentInitializer),
              false,
              prop.objectAssignmentInitializer,
            )
          ) {
            changed = true;
          }
        }
      }
      return changed;
    }
    if (ts.isArrayLiteralExpression(node) && !isDecl) {
      const unwrappedSrc = sourceExpr ? unwrapExpr(sourceExpr) : null;
      const srcElems = unwrappedSrc && ts.isArrayLiteralExpression(unwrappedSrc) ? unwrappedSrc.elements : null;
      for (let idx = 0; idx < node.elements.length; idx += 1) {
        const el = node.elements[idx];
        if (ts.isOmittedExpression(el) || ts.isSpreadElement(el)) continue;
        const elemExpr = srcElems ? srcElems[idx] : null;
        const elemKinds = elemExpr && !ts.isSpreadElement(elemExpr) ? classifyExpr(elemExpr) : emptyKinds;
        if (propagatePattern(el, elemKinds, false, elemExpr)) changed = true;
      }
    }
    return changed;
  };

  let changed = true;
  while (changed) {
    changed = false;
    for (const { target, source, isDecl } of assignments) {
      if (propagatePattern(target, source ? classifyExpr(source) : emptyKinds, isDecl, source)) changed = true;
    }
    for (const { target, name, paramSym, bodySym } of paramToBodyEdges) {
      if (target.fnDecls.has(name)) continue;
      for (const kind of Object.keys(tainted)) {
        if (tainted[kind].has(paramSym) && addTaint(bodySym, kind)) changed = true;
      }
      const srcProps = objPropTaint.get(paramSym);
      if (srcProps) {
        for (const [key, set] of srcProps) {
          for (const kind of set) {
            if (addPropTaint(bodySym, key, kind)) changed = true;
          }
        }
      }
    }
  }

  return { refSym, classifyExpr, classifyProp };
}

function destructuresStorage(pattern, sourceKinds, classifyProp) {
  if (!pattern || sourceKinds.size === 0) return false;
  if (ts.isObjectBindingPattern(pattern)) {
    for (const el of pattern.elements) {
      const key = el.propertyName ? propertyKeyText(el.propertyName) : ts.isIdentifier(el.name) ? el.name.text : null;
      const next = classifyProp(sourceKinds, key);
      if (next.has("storage") || destructuresStorage(el.name, next, classifyProp)) return true;
    }
  } else if (ts.isObjectLiteralExpression(pattern)) {
    for (const prop of pattern.properties) {
      if (ts.isPropertyAssignment(prop)) {
        const next = classifyProp(sourceKinds, propertyKeyText(prop.name));
        const sub = unwrapExpr(prop.initializer);
        const inner =
          sub && ts.isBinaryExpression(sub) && sub.operatorToken.kind === ts.SyntaxKind.EqualsToken ? sub.left : sub;
        if (next.has("storage") || destructuresStorage(inner, next, classifyProp)) return true;
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        if (classifyProp(sourceKinds, prop.name.text).has("storage")) return true;
      }
    }
  }
  return false;
}

function findUnguardedStorageAccesses(filePath, text) {
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, scriptKindFor(filePath));
  const { refSym, classifyExpr, classifyProp } = analyzeLexicalAliases(sf);

  const lines = new Set();
  const record = (node) => {
    if (!isProtectedByTryCatch(node)) {
      lines.add(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
    }
  };
  const visit = (node) => {
    if (
      ts.isIdentifier(node) &&
      STORAGE_ROOTS.has(node.text) &&
      !isDeclarationOrNonValueIdent(node) &&
      (refSym.get(node) ?? null) === null
    ) {
      record(node);
    } else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const baseKinds = classifyExpr(node.expression);
      const prop = staticPropName(node);
      if (baseKinds.has("storage") || (baseKinds.has("global") && prop && STORAGE_ROOTS.has(prop))) {
        record(node);
      }
    } else if (ts.isVariableDeclaration(node) && node.initializer && ts.isObjectBindingPattern(node.name)) {
      const srcKinds = classifyExpr(node.initializer);
      if (srcKinds.has("storage") || destructuresStorage(node.name, srcKinds, classifyProp)) {
        record(node);
      }
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const lhs = unwrapExpr(node.left);
      if (lhs && ts.isObjectLiteralExpression(lhs)) {
        const srcKinds = classifyExpr(node.right);
        if (srcKinds.has("storage") || destructuresStorage(lhs, srcKinds, classifyProp)) {
          record(node);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...lines].sort((a, b) => a - b);
}

function findUnguardedJsonParse(filePath, text) {
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, scriptKindFor(filePath));
  const { classifyExpr } = analyzeLexicalAliases(sf);

  const lines = new Set();
  const visit = (node) => {
    if (ts.isCallExpression(node) && classifyExpr(node.expression).has("jsonParse") && !isProtectedByTryCatch(node)) {
      lines.add(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...lines].sort((a, b) => a - b);
}

test(`SITE-PBT[seed=0x${SEED.toString(16)}] 1. 全站 CSS backdrop-filter 前缀顺序与编译产物 1:1 守恒`, () => {
  for (const file of walk("src", (p) => p.endsWith(".css") && !p.endsWith(".min.css"))) {
    const css = readFileSync(file, "utf8");
    for (const m of css.matchAll(/\{[^{}]*\}/g)) {
      const stdIdx = m[0].search(/(?<![-\w])backdrop-filter\s*:/);
      const webkitIdx = m[0].search(/-webkit-backdrop-filter\s*:/);
      if (stdIdx !== -1 && webkitIdx !== -1) {
        assert.ok(webkitIdx < stdIdx, `${rel(file)}: -webkit-backdrop-filter placed after backdrop-filter`);
      }
    }
  }

  for (const file of walk("src/static/css", (p) => p.endsWith(".css"))) {
    const css = readFileSync(file, "utf8");
    for (const m of css.matchAll(/\{[^{}]*\}/g)) {
      const std = m[0].match(/(?<![-\w])backdrop-filter\s*:\s*([^;{}]+)/);
      if (!std) continue;
      const webkit = m[0].match(/-webkit-backdrop-filter\s*:\s*([^;{}]+)/);
      assert.ok(webkit, `${rel(file)}: static CSS missing -webkit-backdrop-filter`);
      assert.equal(webkit[1].trim(), std[1].trim(), `${rel(file)}: mismatched -webkit-backdrop-filter value`);
      assert.ok(webkit.index < std.index, `${rel(file)}: -webkit-backdrop-filter must precede backdrop-filter`);
    }
  }

  for (const file of walk("templates/assets/css", (p) => p.endsWith(".css"))) {
    const css = readFileSync(file, "utf8");
    const stdCount = [...css.matchAll(/(?<![-\w])backdrop-filter\s*:/g)].length;
    const wkCount = [...css.matchAll(/-webkit-backdrop-filter\s*:/g)].length;
    assert.equal(stdCount, wkCount, `${rel(file)}: backdrop-filter (${stdCount}) !== -webkit-backdrop-filter (${wkCount})`);
  }
});

test("SITE-PBT 2. 全站 target=_blank 与动态 th:target 链接强制携带 rel=noopener (120 cases)", () => {
  const rng = createRng(SEED ^ 0x211);
  const anchorTagRe = /<a\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  const hasSafeBlankRel = (tag) =>
    /\brel\s*=\s*["'][^"']*\bnoopener\b/i.test(tag) ||
    /\bth:rel\s*=\s*(?:"[^"]*\bnoopener\b[^"]*"|'[^']*\bnoopener\b[^']*')/i.test(tag);

  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    for (const m of html.matchAll(anchorTagRe)) {
      const tag = m[0];
      if (!/\btarget\s*=\s*["']_blank["']/i.test(tag) && !/\bth:target\s*=/i.test(tag)) continue;
      assert.ok(hasSafeBlankRel(tag), `${rel(file)}: external/dynamic target missing rel=noopener: ${tag.slice(0, 140)}`);
    }
  }

  const relTokens = ["noopener", "noreferrer", "nofollow", "external", "ugc"];
  for (let i = 0; i < 120; i += 1) {
    const includeNoopener = rng.bool(0.5);
    const dynamicTarget = rng.bool(0.4);
    const dynamicRel = rng.bool(0.25);
    const dynamicRelHasNoopener = dynamicRel && includeNoopener;
    const chosen = relTokens.filter((t) => (t === "noopener" ? includeNoopener : rng.bool(0.35)));
    const targetAttr = dynamicTarget ? 'th:target="${count > 0 ? \'_blank\' : null}"' : 'target="_blank"';
    const relAttr = dynamicRel
      ? dynamicRelHasNoopener
        ? 'th:rel="${ext ? \'noopener noreferrer\' : null}"'
        : 'th:rel="${ext ? \'nofollow\' : null}"'
      : chosen.length
        ? `rel="${chosen.join(" ")}"`
        : "";
    const snippet = `<a href="https://example.test/${i}" ${targetAttr} ${relAttr}>x</a>`;
    const matched = [...snippet.matchAll(anchorTagRe)].map((m) => m[0]);
    assert.equal(matched.length, 1);
    assert.equal(hasSafeBlankRel(matched[0]), includeNoopener);
  }
});

test("外链只补齐缺少的属性，保留作者关系，重复挂载不再写入", () => {
  const location = new URL("https://blog.example/post");
  const writes = [];
  function anchor(href, target = "", rel = []) {
    const tokens = new Set(rel);
    return {
      href,
      target,
      setAttribute(name, value) {
        writes.push([href, name]);
        this[name] = value;
      },
      relList: {
        contains: (token) => tokens.has(token),
        add(...values) {
          writes.push([href, "rel"]);
          values.forEach((value) => tokens.add(value));
        },
      },
    };
  }
  const external = anchor("https://other.example/", "", ["ugc", "nofollow"]);
  const partial = anchor("http://other.example/", "_blank", ["noopener"]);
  const links = [external, partial, anchor("/about"), anchor("mailto:author@example.org")];
  const root = { querySelectorAll: () => links };
  decorateExternalLinks(root, location);
  decorateExternalLinks(root, location);
  assert.equal(external.target, "_blank");
  for (const rel of ["ugc", "nofollow", "noopener", "noreferrer"]) assert.ok(external.relList.contains(rel));
  assert.ok(partial.relList.contains("noreferrer"));
  assert.deepEqual(writes, [
    [external.href, "target"],
    [external.href, "rel"],
    [partial.href, "rel"],
  ]);
});

test("SITE-PBT 3. 全站 th:style url(...) 白名单与引号安全不变量 (240 cases)", () => {
  const rng = createRng(SEED ^ 0x312);
  const authLayout = readText("templates/gateway_fragments/layout.html");
  assert.ok(authLayout.includes("(?i)(?:https?://|/(?!/))[^\\x00-\\x20\\x22\\x27\\x3c\\x3e\\x5c\\x7f()]+"));
  assert.ok(authLayout.includes("|background-image: url('${authSideImage}');|"));
  assert.ok(readText("templates/modules/links/directory.html").includes("data:image/svg[+]xml(?:;charset=utf-8)?,%3csvg"));

  const allowedStyleUrlFiles = new Set([
    "templates/gateway_fragments/layout.html",
    "templates/modules/equipments/card.html",
    "templates/modules/links/directory.html",
    "templates/shop/modules/cover.html",
  ]);
  for (const file of htmlTemplates()) {
    if (/th:style\s*=\s*["'][^"']*url\(/i.test(readFileSync(file, "utf8"))) {
      assert.ok(allowedStyleUrlFiles.has(rel(file)), `unreviewed th:style url(...) in ${rel(file)}`);
    }
  }

  const badSchemes = ["javascript:", "data:", "vbscript:", "//evil.test", "file://", "blob:"];
  const breakoutChars = ["(", ")", "'", '"', "<", ">", "\\", "\n", "\t", "\u0000", "\u007f"];
  for (let i = 0; i < 240; i += 1) {
    const mode = rng.int(0, 2);
    if (mode === 0) {
      const base = rng.pick(["https://cdn.example.test", "http://127.0.0.1:8090", ""]);
      assert.equal(isSafeWebUrl(`${base}/upload/bg%20${i}.webp`, { rejectParens: true }), true);
    } else if (mode === 1) {
      assert.equal(isSafeWebUrl(`${rng.pick(badSchemes)}/x_${i}`, { rejectParens: true }), false);
    } else {
      assert.equal(isSafeWebUrl(`https://example.test/a${rng.pick(breakoutChars)}b_${i}.png`, { rejectParens: true }), false);
    }
  }
});

test("SITE-PBT 4. 全站片段分发入口 (?skyShopShowcase / ?skyBangumi) 仅接受单值白名单 (200 cases)", () => {
  const rng = createRng(SEED ^ 0x413);
  assert.ok(readText("templates/shop/products.html").includes("#lists.size(showcaseValues) == 1"));
  const bangumiEntry = readText("templates/bangumis.html");
  assert.ok(bangumiEntry.includes("#lists.size(skyBangumiValues) == 1"));
  assert.ok(bangumiEntry.includes("'card'.equals(#strings.toString(skyBangumiValues[0]))"));

  const pool = ["card", "1", "full", "sidebar", "", " card ", "CARD", "0"];
  for (let i = 0; i < 200; i += 1) {
    const values = Array.from({ length: rng.int(0, 4) }, () => rng.pick(pool));
    if (values.length !== 1) {
      assert.equal(values.length === 1 && values[0] === "card", false);
      assert.equal(values.length === 1 && (values[0] === "1" || values[0] === "card"), false);
    }
  }
});

test("SITE-PBT 5. 全站零 rev=、零危险动态执行、零裸 WebStorage、死代码防复活", () => {
  const jsFiles = walk("src", (p) => /\.(js|ts)$/.test(p) && !p.endsWith(".min.js"));
  for (const file of [...htmlTemplates(), ...jsFiles]) {
    const content = readFileSync(file, "utf8");
    assert.equal(/(?:[?&]|,\s*)rev\s*=/.test(content), false, `forbidden rev= param in ${rel(file)}`);
    assert.equal(
      /theme\.spec\.version\s*\+\s*["']-[a-z]/i.test(content),
      false,
      `forbidden manual version suffix in ${rel(file)}`,
    );
  }

  // AST 守卫自检：覆盖前置闭合 try、回调、try/finally、参数默认值裸读、实例类字段、括号/方括号访问、别名解构与写属性。
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", "try {} catch {} localStorage.getItem('k');"), [1]);
  assert.deepEqual(
    findUnguardedStorageAccesses("selftest.js", "try { fn(() => sessionStorage.setItem('k','1')); } catch {}"),
    [1],
  );
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", "try { localStorage.removeItem('k'); } finally {}"), [1]);
  assert.deepEqual(
    findUnguardedStorageAccesses("selftest.js", "function f(s = localStorage) { try { s.getItem('k'); } catch {} }"),
    [1],
  );
  assert.deepEqual(
    findUnguardedStorageAccesses("selftest.js", "try { class C { x = localStorage.getItem('k'); } } catch {}"),
    [1],
  );
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", 'localStorage["getItem"]("k");'), [1]);
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", 'window["localStorage"].getItem("k");'), [1]);
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", '(localStorage).getItem("k");'), [1]);
  assert.deepEqual(
    findUnguardedStorageAccesses("selftest.js", 'let s; try { s = localStorage; } catch {}\ns.getItem("k");'),
    [2],
  );
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", "const { localStorage: s } = window;"), [1]);
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", "let s; ({ localStorage: s } = window);"), [1]);
  assert.deepEqual(
    findUnguardedStorageAccesses("selftest.js", 'let s; try { ({ localStorage: s } = window); } catch {}\ns.getItem("k");'),
    [2],
  );
  assert.deepEqual(
    findUnguardedStorageAccesses("selftest.js", 'let a, b; try { a = localStorage; } catch {}\nb = a;\nb.getItem("k");'),
    [3],
  );
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", 'const w = window; w.localStorage.getItem("k");'), [1]);
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", "localStorage.clear();"), [1]);
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", "localStorage.foo = 1;"), [1]);
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", "typeof localStorage;"), [1]);
  assert.deepEqual(
    findUnguardedStorageAccesses("selftest.js", "try { class C { static x = localStorage.getItem('k'); } } catch {}"),
    [],
  );
  assert.deepEqual(findUnguardedStorageAccesses("selftest.js", "const obj = { localStorage: 1 }; obj.localStorage;"), []);
  assert.deepEqual(
    findUnguardedStorageAccesses(
      "selftest.js",
      "let s; try { ({ s = localStorage } = opts); } catch {}\ns.getItem('k');",
    ),
    [2],
  );
  assert.deepEqual(
    findUnguardedStorageAccesses(
      "selftest.js",
      "function f(x = localStorage.getItem('k')) { var localStorage = { getItem() {} }; return x; }",
    ),
    [1],
  );
  // 跨函数/内层遮蔽的同名参数不得误报
  assert.deepEqual(
    findUnguardedStorageAccesses(
      "selftest.js",
      "function a() { try { const s = localStorage; s.getItem('k'); } catch {} }\nfunction b(s) { s.getItem('k'); }",
    ),
    [],
  );
  assert.deepEqual(
    findUnguardedStorageAccesses(
      "selftest.js",
      "let s; try { s = localStorage; } catch {}\n{ const s = obj; s.getItem('k'); }",
    ),
    [],
  );

  for (const file of jsFiles) {
    const text = readFileSync(file, "utf8");
    assert.equal(/\b(?:eval|document\.write)\s*\(|\bnew\s+Function\s*\(/.test(text), false, `unsafe eval in ${rel(file)}`);
    for (const line of findUnguardedStorageAccesses(file, text)) {
      assert.fail(`${rel(file)}:${line}: storage access must be directly inside try/catch`);
    }
  }

  for (const deleted of [
    "templates/modules/categories/category-tree.html",
    "templates/modules/categories/header.html",
    "templates/modules/categories/list-bento.html",
    "templates/modules/categories/list-glass.html",
    "templates/modules/categories/list-hover.html",
    "templates/modules/categories/list-timeline.html",
    "templates/modules/doc/layout.html",
    "templates/modules/media-text.html",
    "scripts/plugin-qa-ai-call.mjs",
    "scripts/plugin-qa-ai-migrate.mjs",
    "scripts/plugin-qa-session.mjs",
  ]) {
    assert.equal(existsSync(join(ROOT, deleted)), false, `deleted dead file reappeared: ${deleted}`);
  }

  assert.equal(/@keyframes\s+(?:rain-fall|fog-roll)\b/.test(readText("src/static/css/index-weather-effects.css")), false);
  assert.equal(/^export\s+function\s+headingDocumentTop\b/m.test(readText("src/common/js/toc-utils.js")), false);
  assert.equal(/^export\s+function\s+buildLinkApplicationPayload\b/m.test(readText("src/apps/links/application.js")), false);
  const linksRuntime = readText("src/apps/links/runtime.js");
  for (const sym of ["LINK_FEED_UNREAD_SUMMARY_API", "LINK_AI_STATUS_API", "parseLinksState", "historyPath", "parseSiteMetadata"]) {
    assert.equal(new RegExp(`^export\\s+(?:const|function)\\s+${sym}\\b`, "m").test(linksRuntime), false, `re-exported ${sym}`);
  }
  assert.equal(/\bwindow\.SkyUtils\b/.test(readText("src/common/js/base.js")), false, "dead window.SkyUtils resurrected");
  assert.equal(/\bcreateCommentDrawer\b|\bcommentDrawer\b/.test(readText("src/common/js/alpine-modules.js")), false, "dead commentDrawer resurrected");
  assert.equal(/\binitReadingProgress\b|\binitScrollToTop\b/.test(readText("src/pages/post/post.js")), false, "dead post progress/scrollTop resurrected");
  assert.equal(/\bcategory-items\b/.test(readText("src/pages/categories/categories.js")), false, "dead category-items event resurrected");
  const contractsText = readText("scripts/plugin-contracts.mjs");
  for (const m of contractsText.matchAll(/evidence:\s*"([^"]+)"/g)) {
    for (const part of m[1].split(";").map((s) => s.trim()).filter(Boolean)) {
      assert.ok(existsSync(join(ROOT, part)), `scripts/plugin-contracts.mjs: broken evidence path -> ${part}`);
    }
  }
});

test("SITE-PBT 6. 全站所有 templates/**/*.html 禁用 theme.config?.ident 可选点号 (防 SpEL EL1008E)", () => {
  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    const hits = [...html.matchAll(/theme\.config(?:\??\.[A-Za-z_][A-Za-z0-9_]*|\??\['[^']+'\])+/g)]
      .map((m) => m[0])
      .filter((expr) => /\?\.[A-Za-z_]/.test(expr) && !expr.endsWith("?.get") && !expr.includes("?.toString"));
    assert.deepEqual(hits, [], `${rel(file)}: unsafe SpEL optional dot notation on theme.config`);
  }
});

test("SITE-PBT 7. 全站模板开发注释统一使用 Thymeleaf 解析期注释 <!--/* ... */--> 且成对闭合", () => {
  const tokenRe = /<(script|style|textarea)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[a-zA-Z!/][^>"']*(?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    assert.equal(
      (html.match(/<!--\/\*/g) ?? []).length,
      (html.match(/\*\/-->/g) ?? []).length,
      `${rel(file)}: unbalanced <!--/* */--> parser comments`,
    );
    for (const m of html.matchAll(tokenRe)) {
      const tok = m[0];
      if (!tok.startsWith("<!--") || tok.startsWith("<!--/*")) continue;
      const inner = tok.slice(4, -3);
      if (inner.includes("/*") || inner.includes("*/")) continue;
      assert.match(
        inner,
        /^\s*(?:plugin-contract:|prettier-ignore|\[if\b|\/th:)/i,
        `${rel(file)}: wire-emitted HTML comment found (use <!--/* ... */-->): ${tok.slice(0, 80)}`,
      );
    }
  }
});

test("SITE-PBT 8. Tailwind @source 不反向扫描构建产物且 settings.yaml 别名 <= 50", () => {
  const tw = readText("src/common/css/tailwind.css");
  assert.ok(tw.includes('@import "tailwindcss" source(none);'));
  const sources = [...tw.matchAll(/@source\s+["']([^"']+)["']/g)].map((m) => m[1]);
  assert.equal(new Set(sources).size, sources.length, "duplicate @source directive");
  for (const src of sources) assert.equal(src.includes("templates/assets"), false);

  const { nonScalarAliases } = countNonScalarYamlAliases(readText("settings.yaml"));
  assert.ok(nonScalarAliases <= 50, `settings.yaml nonScalarAliases=${nonScalarAliases} > 50`);
  assert.equal(/[&*]id\d+\b/.test(readText("settings.yaml")), false, "settings.yaml must not contain machine-dumped &idN anchors");

  const builtMainCss = readText("templates/assets/css/main.css");
  for (const bogus of ["\\!menu", "\\!loading", "\\!status", "\\!link"]) {
    assert.equal(builtMainCss.includes(`.${bogus}`), false, `main.css leaked false-positive selector .${bogus}`);
  }
  for (const entry of ["post", "page", "doc", "about"]) {
    const built = readText(`templates/assets/css/${entry}.css`);
    assert.equal(built.includes(".sky-rich-content"), false, `${entry}.css must not re-inline rich-content.css`);
    assert.equal(built.includes("--halo-hyperlink-card-bg-color"), false, `${entry}.css must not re-inline article-content.css`);
  }
  for (const layout of ["default", "centered", "split"]) {
    assert.equal(
      readText(`templates/assets/css/auth-${layout}.css`).includes(".halo-form"),
      false,
      `auth-${layout}.css must not re-inline auth-common.css`,
    );
  }
  const builtShopBase = readText("templates/assets/css/shop.css");
  assert.equal(builtShopBase.includes(".sky-rich-content"), false, "shop.css must not inline rich-content.css");
  assert.equal(builtShopBase.includes(".sky-shop-trade__head"), false, "shop.css must not inline trade.css");
  assert.equal(builtShopBase.includes(".sky-shop-catalog"), false, "shop.css must not inline catalog.css");
  assert.equal(builtShopBase.includes(".sky-shop-detail"), false, "shop.css must not inline detail.css");
});

test("SITE-PBT 9. 构建产物 templates/assets/ 零开发注释残留（源码注释不受影响）", () => {
  for (const file of walk("templates/assets", (p) => p.endsWith(".css"))) {
    const css = readFileSync(file, "utf8");
    // Preserve mandatory MIT /*! ... */ license banners; forbid all developer /* ... */ comments.
    const comments = css.match(/\/\*(?!!)[\s\S]*?\*\//g) ?? [];
    assert.equal(comments.length, 0, `${rel(file)}: built CSS still contains ${comments.length} comment(s)`);
  }
  const builtQr = "templates/assets/qrcode/qrcode-share.html";
  if (existsSync(join(ROOT, builtQr))) {
    const html = readText(builtQr);
    assert.equal(/<!--[\s\S]*?-->/.test(html), false, `${builtQr}: built HTML still contains comment(s)`);
  }
});

test("SITE-PBT 10. 无障碍 (img alt / button type)、JSON.parse 容错、资源释放与零重复 CSS 声明", () => {
  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
      const ok = /\b(?:th:)?alt\s*=/i.test(m[0]) || /th:attr\s*=[^"']*["'][^"']*\balt=/i.test(m[0]);
      assert.ok(ok, `${rel(file)}: <img> missing alt attribute: ${m[0].slice(0, 80)}`);
    }
    for (const m of html.matchAll(/<button\b[^>]*>/gi)) {
      assert.match(m[0], /\b(?:th:)?type\s*=/i, `${rel(file)}: <button> missing explicit type=: ${m[0].slice(0, 80)}`);
    }
  }

  // AST 守卫自检：JSON.parse（含方括号、括号、全局根、别名与实例类字段）必须直接位于带 catch 的 try 块内。
  assert.deepEqual(findUnguardedJsonParse("selftest.js", "try {} catch {} JSON.parse(x);"), [1]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", "try { cb(() => JSON.parse(x)); } catch {}"), [1]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", "try { JSON.parse(x); } finally {}"), [1]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", 'JSON["parse"](x);'), [1]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", '(JSON).parse(x);'), [1]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", 'globalThis["JSON"]["parse"](x);'), [1]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", "window?.JSON?.parse(x);"), [1]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", "const { parse } = JSON;\nparse(x);"), [2]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", "let parse; ({ parse } = JSON);\nparse(x);"), [2]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", "const p1 = JSON.parse; const p2 = p1;\np2(x);"), [2]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", 'const { JSON: { parse: p } } = window;\np(x);'), [2]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", 'const J = window.JSON; J["parse"](x);'), [1]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", "try { class C { x = JSON.parse('{}'); } } catch {}"), [1]);
  assert.deepEqual(findUnguardedJsonParse("selftest.js", "try { class C { static x = JSON.parse('{}'); } } catch {}"), []);
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "const { parse = JSON.parse } = options;\nparse(x);"),
    [2],
  );
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "let p; ({ parse: p = JSON.parse } = options);\np(x);"),
    [2],
  );
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "function f(p = JSON.parse) {\nvar p;\nreturn p(x);\n}"),
    [3],
  );
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "function f({ parse = JSON.parse } = options) {\nreturn parse(x);\n}"),
    [2],
  );
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "function f({ a: { parse = JSON.parse } = {} }) {\nreturn parse(x);\n}"),
    [2],
  );
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "function read({ parse } = { parse: JSON.parse }) {\nreturn parse('{');\n}"),
    [2],
  );
  assert.deepEqual(
    findUnguardedJsonParse(
      "selftest.js",
      "function read({ a: { parse } } = { a: { parse: JSON.parse } }) {\nreturn parse('{');\n}",
    ),
    [2],
  );
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "let parse; ({ parse } = { parse: JSON.parse });\nparse('{');"),
    [2],
  );
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "const box = { parse: JSON.parse }; const { parse } = box;\nparse('{');"),
    [2],
  );
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "function read(box = { parse: JSON.parse }) {\nreturn box.parse('{');\n}"),
    [2],
  );
  // 同级函数体 function 提升覆盖形参初值，无论 var 写在前后均保持一致
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "function f(p = JSON.parse) { var p; function p() {} return p('{'); }"),
    [],
  );
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "function f(p = JSON.parse) { function p() {} var p; return p('{'); }"),
    [],
  );
  assert.deepEqual(
    findUnguardedJsonParse("selftest.js", "const [p] = [JSON.parse];\np(x);"),
    [2],
  );
  assert.deepEqual(
    findUnguardedJsonParse(
      "selftest.js",
      "function f(x = JSON.parse('{}')) { var JSON = { parse: () => 1 }; return x; }",
    ),
    [1],
  );
  assert.deepEqual(
    findUnguardedJsonParse(
      "selftest.js",
      "function a() { const { parse } = JSON; try { return parse('{}'); } catch { return null; } }\nfunction b(parse) { return parse('{}'); }",
    ),
    [],
  );

  for (const file of walk("src", (p) => /\.(js|ts)$/.test(p) && !p.endsWith(".min.js"))) {
    const text = readFileSync(file, "utf8");
    for (const line of findUnguardedJsonParse(file, text)) {
      assert.fail(`${rel(file)}:${line}: JSON.parse must be directly inside try/catch`);
    }
    if (/\bsetInterval\s*\(/.test(text)) {
      assert.match(text, /\bclearInterval\s*\(/, `${rel(file)}: setInterval without clearInterval`);
    }
    for (const obs of ["MutationObserver", "ResizeObserver", "IntersectionObserver"]) {
      if (new RegExp(`new\\s+${obs}\\b`).test(text)) {
        assert.match(text, /\.disconnect\s*\(/, `${rel(file)}: ${obs} without disconnect()`);
      }
    }
    for (const m of text.matchAll(/^(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(/gm)) {
      const hits = (text.match(new RegExp(`\\b${m[1]}\\b`, "g")) ?? []).length;
      assert.ok(hits > 1, `${rel(file)}: dead top-level function ${m[1]}()`);
    }
  }

  for (const file of walk("src", (p) => p.endsWith(".css") && !p.endsWith(".min.css"))) {
    const css = readFileSync(file, "utf8");
    for (const m of css.matchAll(/\{([^{}]+)\}/g)) {
      const seen = new Set();
      for (const raw of m[1].split(";")) {
        const decl = raw.trim();
        if (!decl || decl.startsWith("/*")) continue;
        assert.equal(seen.has(decl), false, `${rel(file)}: duplicate CSS declaration "${decl}"`);
        seen.add(decl);
      }
    }
  }
});

test("SITE-PBT 11. 仓库 Markdown 相对路径链接零断链", () => {
  const mdFiles = [
    ...walk("docs", (p) => p.endsWith(".md")),
    ...walk(".agents", (p) => p.endsWith(".md")),
    join(ROOT, "README.md"),
    join(ROOT, "scripts/README.md"),
  ].filter(existsSync);
  for (const file of mdFiles) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\[[^\]]+\]\(([^)#\s]+)(?:#[^)\s]*)?\)/g)) {
      const target = m[1];
      if (/^(?:https?:|mailto:|file:|data:|\/)/i.test(target)) continue;
      assert.ok(existsSync(resolve(dirname(file), target)), `${rel(file)}: broken relative link -> ${target}`);
    }
  }
});

test("SITE-PBT 12. 全站模板与静态二维码页零内联 DOM 事件属性 (CSP 友好)", () => {
  const inlineEventRe = /(?:^|[\s<])on[a-z]+\s*=/i;
  for (const file of [...htmlTemplates(), join(ROOT, "src/static/qrcode/qrcode-share.html")]) {
    const html = readFileSync(file, "utf8");
    const stripped = html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "");
    const hit = stripped.match(inlineEventRe);
    assert.equal(hit, null, `${rel(file)}: unexpected inline DOM event attribute (${hit?.[0]})`);
  }
  assert.equal(inlineEventRe.test(readText("src/static/qrcode/qrcode-share.html")), false, "qrcode-share.html has inline event handler");
});

test("SITE-PBT 13. 发布 .zip 硬准则：严禁打入 scripts/、src/、docs/、测试或本地 QA 文件", () => {
  const pkg = JSON.parse(readText("package.json"));
  const buildCmd = String(pkg.scripts?.build || "");
  assert.match(buildCmd, /\btheme-package\b/, "package.json scripts.build must invoke theme-package");
  assert.equal(
    /\btheme-package\b[^&|;]*(?:\s-a\b|\s--all\b)/.test(buildCmd),
    false,
    "package.json scripts.build must NEVER pass -a/--all to theme-package",
  );
  assert.match(buildCmd, /\bverify:seo:package\b/, "package.json scripts.build must run verify:seo:package");

  const seoChecker = readText("scripts/verify-seo-contracts.mjs");
  assert.match(seoChecker, /\bscripts\b/, "verify-seo-contracts.mjs must explicitly forbid scripts/ in zip archive");

  const cliPath = join(ROOT, "node_modules/@halo-dev/theme-package-cli/index.js");
  if (existsSync(cliPath)) {
    const cli = readFileSync(cliPath, "utf8");
    const essential = cli.match(/const\s+essentialPaths\s*=\s*\[([\s\S]*?)\];/);
    assert.ok(essential, "theme-package-cli essentialPaths block not found");
    for (const banned of ["scripts", "src/", "docs/", ".local-qa", ".agents", "test"]) {
      assert.equal(essential[1].includes(banned), false, `theme-package-cli essentialPaths must not include ${banned}`);
    }
  }
});

test("SITE-PBT 14. theme.config 键名有效、Iconify ['value'] 类型守卫及 nav.html 菜单查询空安全", () => {
  const settings = readText("settings.yaml");
  const groups = new Set([...settings.matchAll(/^ {4}- group:\s*([A-Za-z0-9_]+)/gm)].map((m) => m[1]));
  const pagesStart = settings.indexOf("    - group: pages");
  assert.ok(pagesStart >= 0, "settings.yaml missing group: pages");
  const nextGroup = settings.indexOf("\n    - group:", pagesStart + 10);
  const pagesBlock = settings.slice(pagesStart, nextGroup > 0 ? nextGroup : undefined);
  const pageKeys = new Set(
    [...pagesBlock.matchAll(/^ {8}- \$formkit: group\n {10}name:\s*([A-Za-z0-9_]+)/gm)].map((m) => m[1]),
  );

  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    for (const m of html.matchAll(/theme\.config(?:\.([A-Za-z_][A-Za-z0-9_]*)|\??\['([^']+)'\])/g)) {
      const key = m[1] || m[2];
      assert.ok(groups.has(key), `${rel(file)}: unknown theme.config root group "${key}"`);
    }
    for (const m of html.matchAll(/theme\.config(?:\.pages|\??\['pages'\])(?:\.([A-Za-z_][A-Za-z0-9_]*)|\??\['([^']+)'\])/g)) {
      const key = m[1] || m[2];
      assert.ok(pageKeys.has(key), `${rel(file)}: unknown theme.config.pages key "${key}"`);
    }
    for (const m of html.matchAll(/([#A-Za-z_][A-Za-z0-9_.]*)\['value'\]/g)) {
      if (m[1] === "#this") continue;
      const ctx = html.slice(Math.max(0, m.index - 320), m.index + 40);
      assert.ok(
        ctx.includes("instanceof T(java.lang.String)"),
        `${rel(file)}: unguarded Iconify ['value'] access on ${m[1]}`,
      );
    }
  }

  const navHtml = readText("templates/modules/nav.html");
  assert.equal((navHtml.match(/menuFinder\.getByName\(/g) ?? []).length, 1, "nav.html should query primary menu once");
  assert.equal(
    (navHtml.match(/contributorFinder\.getContributor\(/g) ?? []).length,
    1,
    "nav.html should query currentUser once",
  );
  assert.ok(navHtml.includes("siteStatsFinder.getStats()"), "nav.html should reuse siteStatsFinder for mobile drawer stats");
  assert.equal(navHtml.includes("tagFinder.listAll()"), false, "nav.html must use tagFinder.list(1, 1)?.total instead of tagFinder.listAll()");
  assert.ok(navHtml.includes("isSignedIn="), "nav.html must derive isSignedIn from #authentication before resolving currentUser");
  assert.ok(navHtml.includes("primaryMenu?.menuItems"), "nav.html must null-guard primaryMenu?.menuItems");

  // 回归守卫：禁止同一 HTML 标签上 th:if/th:unless 引用同标签 th:with 定义的变量（Thymeleaf 中 th:if 优先级 300 先于 th:with 600）
  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    let cursor = 0;
    while (cursor < html.length) {
      if (html.startsWith("<!--", cursor)) {
        const end = html.indexOf("-->", cursor + 4);
        cursor = end < 0 ? html.length : end + 3;
        continue;
      }
      if (html[cursor] === "<" && /[A-Za-z]/.test(html[cursor + 1] || "")) {
        const start = cursor;
        cursor += 1;
        let quote = null;
        while (cursor < html.length) {
          const ch = html[cursor];
          if (quote) {
            if (ch === quote) quote = null;
          } else if (ch === '"' || ch === "'") {
            quote = ch;
          } else if (ch === ">") {
            cursor += 1;
            break;
          }
          cursor += 1;
        }
        const rawTag = html.slice(start, cursor);
        if (!rawTag.includes("th:with") || (!rawTag.includes("th:if") && !rawTag.includes("th:unless"))) continue;
        const attrs = {};
        let idx = rawTag.search(/\s/);
        while (idx >= 0 && idx < rawTag.length) {
          while (idx < rawTag.length && /[\s/>]/.test(rawTag[idx])) idx += 1;
          const ns = idx;
          while (idx < rawTag.length && !/[\s=/>]/.test(rawTag[idx])) idx += 1;
          const attrName = rawTag.slice(ns, idx);
          if (!attrName) break;
          while (idx < rawTag.length && /\s/.test(rawTag[idx])) idx += 1;
          if (rawTag[idx] === "=") {
            idx += 1;
            while (idx < rawTag.length && /\s/.test(rawTag[idx])) idx += 1;
            const q = rawTag[idx];
            if (q === '"' || q === "'") {
              idx += 1;
              const vs = idx;
              while (idx < rawTag.length && rawTag[idx] !== q) idx += 1;
              attrs[attrName] = rawTag.slice(vs, idx);
              idx += 1;
            } else {
              const vs = idx;
              while (idx < rawTag.length && !/[\s>]/.test(rawTag[idx])) idx += 1;
              attrs[attrName] = rawTag.slice(vs, idx);
            }
          }
        }
        if (attrs["th:with"] && (attrs["th:if"] || attrs["th:unless"])) {
          const withVars = [...attrs["th:with"].matchAll(/(?:^|,)\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/g)].map((m) => m[1]);
          const cond = [attrs["th:if"], attrs["th:unless"]]
            .filter(Boolean)
            .join(" | ")
            .replace(/'(?:\\.|[^'\\])*'/g, "''");
          for (const varName of withVars) {
            const line = html.slice(0, start).split("\n").length;
            assert.equal(
              new RegExp(`(?<![A-Za-z0-9_.#])${varName}\\b`).test(cond),
              false,
              `${rel(file)}:${line}: th:if/th:unless references same-element th:with var "${varName}" (th:if runs before th:with)`,
            );
          }
        }
        continue;
      }
      cursor += 1;
    }
  }

  // 回归守卫：分类/标签分页与具体归档 canonical 不得残留 firstCollectionPage，也不得丢失归档 slug
  for (const [file, entity] of [
    ["templates/modules/categories/layout.html", "category"],
    ["templates/modules/tags/layout.html", "tag"],
  ]) {
    const layoutHtml = readText(file);
    assert.equal(layoutHtml.includes("firstCollectionPage"), false, `${file}: stale firstCollectionPage reference`);
    assert.ok(
      layoutHtml.includes(`data-collection-base=\${${entity} != null ? ${entity}.status.permalink : collectionBase}`),
      `${file}: concrete ${entity} archive must pass ${entity}.status.permalink as data-collection-base`,
    );
    assert.ok(
      layoutHtml.includes("collectionTotalPages"),
      `${file}: collection data-collection-total-pages must reference collectionTotalPages`,
    );
  }
  const authLayoutHtml = readText("templates/gateway_fragments/layout.html");
  assert.match(
    authLayoutHtml,
    /authLayout\s*=\s*\$\{rawAuthLayout == 'split' or rawAuthLayout == 'centered' \? rawAuthLayout : 'default'\}/,
    "gateway_fragments/layout.html must allowlist authLayout to default|split|centered",
  );
  for (const file of walk("src", (p) => (p.endsWith(".js") || p.endsWith(".ts")) && !p.endsWith(".min.js"))) {
    if (rel(file) === "src/common/js/http.js") continue;
    const code = readFileSync(file, "utf8");
    assert.equal(
      /\bAbortSignal\.(?:any|timeout)\s*\(/.test(code),
      false,
      `${rel(file)}: direct AbortSignal.any/timeout bypasses http.js compatibility fallback`,
    );
  }
  const mockContent = (dataset) => ({ dataset, querySelector: () => null, querySelectorAll: () => [] });
  assert.equal(
    collectionCanonical(
      mockContent({ collectionBase: "/categories/tech", collectionMode: "path", collectionPage: "1", collectionTotalPages: "2" }),
      new URL("https://example.test/categories/tech"),
      "https://example.test",
    ),
    "https://example.test/categories/tech",
  );
  assert.equal(
    collectionCanonical(
      mockContent({ collectionBase: "/categories/tech", collectionMode: "path", collectionPage: "2", collectionTotalPages: "2" }),
      new URL("https://example.test/categories/tech/page/2"),
      "https://example.test",
    ),
    "https://example.test/categories/tech/page/2",
  );
  assert.equal(
    collectionCanonical(
      mockContent({ collectionBase: "/categories", collectionMode: "query", collectionPage: "2", collectionTotalPages: "3" }),
      new URL("https://example.test/categories?p=2"),
      "https://example.test",
    ),
    "https://example.test/categories?p=2",
  );
  assert.equal(
    collectionCanonical(
      mockContent({ collectionBase: "/photos", collectionMode: "photos", collectionPage: "2", collectionTotalPages: "3", collectionSize: "bad!" }),
      new URL("https://example.test/photos?page=2&size=bad!"),
      "https://example.test",
    ),
    "https://example.test/photos?page=2",
  );
  assert.equal(/\bprimaryMenu\.menuItems\b/.test(navHtml), false, "nav.html must not use unguarded primaryMenu.menuItems");
  assert.ok(readText("src/common/js/steam-api.js").includes('"sky_steam_cache"'), "steam-api.js must define shared sky_steam_cache");
  assert.ok(readText("src/pages/steam/steam.js").includes("steam-api.js"), "steam.js must reuse steam-api.js");
  assert.ok(readText("src/common/js/widget-components.js").includes("steam-api.js"), "widget-components.js must reuse steam-api.js");
});

test("SITE-PBT 15. Swup localQueryKeys 与页面局部状态键一致且保留外部查询参数 (200 cases)", () => {
  const rng = createRng(SEED ^ 0x515);
  const origin = "https://example.test";
  const externalKeys = ["preview-theme", "utm_source", "ref"];

  for (let i = 0; i < 200; i += 1) {
    const trail = rng.bool(0.3) ? "/" : "";
    const ext = externalKeys.filter(() => rng.bool(0.4)).map((k) => [k, `v${rng.int(1, 99)}`]);
    const baseLinks = new URL(`/links${trail}`, origin);
    const fullLinks = new URL(`/links${trail}`, origin);
    for (const [k, v] of ext) {
      baseLinks.searchParams.set(k, v);
      fullLinks.searchParams.set(k, v);
    }
    for (const key of MANAGED_QUERY_KEYS) {
      if (rng.bool(0.45)) fullLinks.searchParams.set(key, `m${rng.int(0, 50)}`);
    }
    assert.equal(resolveThemeUrl(fullLinks.toString(), origin), resolveThemeUrl(baseLinks.toString(), origin));
    for (const [k, v] of ext) {
      assert.ok(resolveThemeUrl(fullLinks.toString(), origin).includes(`${k}=${v}`));
    }

    const eqPath = rng.bool(0.5) ? `/equipments${trail}` : `/equipments/page/${rng.int(1, 20)}${trail}`;
    const baseEq = new URL(eqPath, origin);
    const fullEq = new URL(eqPath, origin);
    for (const [k, v] of ext) {
      baseEq.searchParams.set(k, v);
      fullEq.searchParams.set(k, v);
    }
    fullEq.searchParams.set("piece", `gear-${i}`);
    assert.equal(resolveThemeUrl(fullEq.toString(), origin), resolveThemeUrl(baseEq.toString(), origin));

    // PluginCommentWidget 3.5.1+ 评论分页参数 comment-page 必须随固定链接保留，
    // 供组件双向同步分页与浏览器前进/后退。
    const postBase = new URL(`/archives/post-${i}`, origin);
    const postCommentPage = new URL(`/archives/post-${i}`, origin);
    for (const [k, v] of ext) {
      postBase.searchParams.set(k, v);
      postCommentPage.searchParams.set(k, v);
    }
    const commentPage = String(rng.int(1, 20));
    postBase.searchParams.set("comment-page", commentPage);
    postCommentPage.searchParams.set("comment-page", commentPage);
    postBase.searchParams.sort();
    postCommentPage.searchParams.sort();
    const resolvedCommentUrl = new URL(resolveThemeUrl(postCommentPage.toString(), origin), origin);
    assert.equal(resolvedCommentUrl.pathname + resolvedCommentUrl.search, postBase.pathname + postBase.search);
  }
});

test("SITE-PBT 16. 动态 URL 白名单、天气缓存零 SVG 直写与 35 主题语义对比度守卫 (240 cases)", () => {
  const rng = createRng(SEED ^ 0x616);
  const origin = "https://example.test";
  const badSchemes = ["javascript:", " JaVaScRiPt:", "data:text/html,", "vbscript:", "file://", "blob:"];
  const ctrlChars = ["\u0000", "\u0007", "\t", "\n", "\r", "\u001f", "\u007f"];

  for (let i = 0; i < 240; i += 1) {
    const kind = rng.int(0, 2);
    if (kind === 0) {
      const pad = rng.bool(0.3) ? " " : "";
      const prefix = rng.pick(["https://cdn.example.test", "http://localhost:8090", ""]);
      assert.equal(validateMomentUrl(`${pad}${prefix}/upload/m_${i}.webp${pad}`, origin), true);
    } else if (kind === 1) {
      assert.equal(validateMomentUrl(`${rng.pick(badSchemes)}alert(${i})`, origin), false);
    } else {
      assert.equal(validateMomentUrl(`https://example.test/a${rng.pick(ctrlChars)}b_${i}.png`, origin), false);
    }
  }
  assert.equal(validateMomentUrl("", origin), false);
  assert.equal(validateMomentUrl("   ", origin), false);
  assert.equal(validateMomentUrl(null, origin), false);
  assert.equal(validateMomentUrl("https://example.test/a\\b.png", origin), false);
  assert.equal(validateMomentUrl("\\\\evil.test\\a.png", origin), false);

  // 瞬间多媒体服务端与发布端同组验收样例：兼容空格路径/相对/协议相对/严格 IPv6/补充平面 IDN，拒绝空主机、仅端口、无效 IPv6、无效 IPv4、Unicode 空白、/// 与裁剪前控制字符。
  const momentsMediaHtml = readText("templates/modules/moments/media.html");
  assert.ok(
    momentsMediaHtml.includes("!url.matches('(?s).*[\\x00-\\x1f\\x7f].*')"),
    "moments/media.html must reject control chars before trim",
  );
  const mediaRegexMatch = momentsMediaHtml.match(/\.matches\('\(\?i\)([^']+)'\)/);
  assert.ok(mediaRegexMatch, "moments/media.html must define (?i) URL allowlist regex");
  const mediaUrlRe = new RegExp(`^(?:${mediaRegexMatch[1]})$`, "iu");
  const hasCtrl = (raw) => [...raw].some((ch) => {
    const cp = ch.codePointAt(0);
    return cp < 0x20 || cp === 0x7f;
  });
  const testMediaTemplate = (raw) =>
    typeof raw === "string" && !hasCtrl(raw) && mediaUrlRe.test(raw.replace(/^ +| +$/g, ""));
  for (const validUrl of [
    "/upload/A B.jpg",
    " https://example.com/a.jpg ",
    "upload/a.jpg",
    "upload/my photo 1.webp",
    "//cdn.example.com/a.jpg",
    "//cdn.example.com:8443/a b.jpg",
    "https://cdn.example.com/a b.jpg",
    "HTTP://example.com:8090/v.mp4?t=1#s",
    "https://localhost:8090/a.png",
    "https://127.0.0.1:8090/a.png",
    "https://[::1]:8090/a.png",
    "https://[::]/a.png",
    "https://[2001:db8::1]/a.png",
    "https://[::ffff:192.0.2.128]/a.png",
    "https://[2001:db8:0:0:0:0:2:1]/a.png",
    "https://例子.测试/图 片.webp",
    "https://𠀀.test/a.jpg",
  ]) {
    assert.equal(testMediaTemplate(validUrl), true, `moments/media.html should accept ${validUrl}`);
    assert.equal(validateMomentUrl(validUrl, origin), true, `validateMomentUrl should accept ${validUrl}`);
  }
  for (const badUrl of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,x",
    "https:example.com/a.jpg",
    "https://",
    "https://:443/a.jpg",
    "https://example.com:/a.jpg",
    "https://example.com:65536/a.jpg",
    "https://example.com:99999/a.jpg",
    "https://999.999.999.999/a.jpg",
    "https://a.123/a.jpg",
    "https://a.𝟙/a.jpg",
    "https://a.١/a.jpg",
    "\u00a0",
    "\u2003",
    "\u200b",
    "\ufeff",
    "\u00a0https://example.com/a.jpg",
    "https://[1:2]/a.jpg",
    "https://[:::]/a.jpg",
    "https://[1::2::3]/a.jpg",
    "https://[1:2:3:4:5:6:7]/a.jpg",
    "https://[1:2:3:4:5:6:7::8]/a.jpg",
    "https://[1:2:3:4:5:6:7:8:9]/a.jpg",
    "https://[::ffff:999.0.0.1]/a.jpg",
    "https://a b/a.jpg",
    "https://a\u2003b.test/a.jpg",
    "https://a\u00a0b.test/a.jpg",
    "https://a\u3000b.test/a.jpg",
    "https:// /a.jpg",
    "https://user:pass@example.com/a.jpg",
    "https://a\u0007b.com/a.jpg",
    "https://-bad.example/a.jpg",
    "https://a..b/a.jpg",
    "//",
    "//:443/a.jpg",
    "//a b/a.jpg",
    "///a.jpg",
    ":foo",
    "?q=1",
    "#hash",
    "\\\\evil.test\\a.jpg",
    "https://example.com/a\\b.jpg",
    "\nhttps://example.com/a.jpg",
    "https://example.com/a.jpg\t",
    "\u0000/upload/a.jpg",
    "/upload/a\u0000b.jpg",
    "/upload/a\nb.jpg",
    "/upload/a\u007fb.jpg",
    "",
  ]) {
    assert.equal(testMediaTemplate(badUrl), false, `moments/media.html must reject ${JSON.stringify(badUrl)}`);
    assert.equal(validateMomentUrl(badUrl, origin), false, `validateMomentUrl must reject ${JSON.stringify(badUrl)}`);
  }

  // 页脚与字体 CDN 服务端正则回归：支持严格 IPv6 与补充平面 IDN，拒绝仅端口/无效 IPv6/Unicode 空白/空主机
  const footerHtml = readText("templates/modules/footer.html");
  for (const m of footerHtml.matchAll(/\.matches\('\(\?i\)([^']+)'\)/g)) {
    const re = new RegExp(`^(?:${m[1]})$`, "iu");
    assert.equal(re.test("https://beian.miit.gov.cn/"), true);
    assert.equal(re.test("https://example.com:443/p"), true);
    assert.equal(re.test("https://[::1]:443/p"), true);
    assert.equal(re.test("https://𠀀.test/p"), true);
    assert.equal(re.test("https://:443/p"), false, `footer regex accepted port-only host: ${m[1]}`);
    assert.equal(re.test("https://[1:2]/p"), false, `footer regex accepted invalid IPv6: ${m[1]}`);
    assert.equal(re.test("https://a b/p"), false, `footer regex accepted space in host: ${m[1]}`);
    assert.equal(re.test("https://a\u2003b.test/p"), false, `footer regex accepted U+2003 in host: ${m[1]}`);
    assert.equal(re.test("https://"), false);
  }
  const fontLoaderHtml = readText("templates/modules/font-loader.html");
  const fontMatches = [...fontLoaderHtml.matchAll(/\.matches\('\(\?i\)([^']+)'\)/g)];
  assert.equal(fontMatches.length, 2, "font-loader.html should declare 2 fontCdn allowlists");
  for (const m of fontMatches) {
    const re = new RegExp(`^(?:${m[1]})$`, "iu");
    assert.equal(re.test("https://cdn.5ee.net/fonts"), true);
    assert.equal(re.test("https://[::1]:8443/fonts"), true);
    assert.equal(re.test("https://𠀀.test/fonts"), true);
    assert.equal(re.test("/fonts"), true);
    assert.equal(re.test("https://:443/fonts"), false);
    assert.equal(re.test("https://[1:2]/fonts"), false);
    assert.equal(re.test("https://a\u2003b.test/fonts"), false);
    assert.equal(re.test("https://cdn.5ee.net/fonts?v=1"), false);
    assert.equal(re.test("https://cdn.5ee.net/fonts#x"), false);
    assert.equal(re.test("///fonts"), false);
  }

  // 页脚外部兼容片段名回归守卫
  for (const frag of ["footer", "navigation-section", "social-section", "copyright-section"]) {
    assert.ok(
      new RegExp(`th:fragment="${frag}"`).test(footerHtml),
      `footer.html missing backward-compatible th:fragment="${frag}"`,
    );
  }

  const weatherCard = readText("src/common/js/alpine/weather-card.js");
  const applyBody = sliceBetween(weatherCard, "applyWeatherData(d) {", "},");
  assert.equal(applyBody.includes("d.weatherIconSvg"), false, "applyWeatherData must not trust cached HTML SVG");
  assert.ok(applyBody.includes("this.getInlineWeatherIcon("), "applyWeatherData must rebuild SVG from whitelist");
  const qrHtml = readText("src/static/qrcode/qrcode-share.html");
  assert.ok(qrHtml.includes("http:") && qrHtml.includes("https:"), "qrcode-share.html must restrict protocol to http/https");

  const docCss = readText("src/pages/doc/doc.css");
  assert.match(docCss, /\.admonition-icon\s+svg\s*\{[^}]*fill:\s*var\(--admonition-fg/s);
  for (const [variant, token] of [
    ["info", "info"],
    ["note", "primary"],
    ["tip", "success"],
    ["warning", "warning"],
    ["danger", "error"],
  ]) {
    assert.match(
      docCss,
      new RegExp(`\\.admonition-${variant}\\s*\\{[^}]*--admonition-fg:\\s*var\\(--color-${token}-content\\)`, "s"),
    );
  }
  assert.match(readText("src/common/css/base.css"), /--halo-cw-primary-contrast-color:\s*var\(--color-primary-content\)/);
  assert.match(readText("src/pages/steam/steam.css"), /\.steam-pagination-btn:hover\s*\{[^}]*color:\s*var\(--color-primary-content\)/s);
  assert.match(readText("src/pages/auth/themes/split.css"), /\.features-content\s*\{[^}]*color:\s*var\(--color-primary-content\)/s);
  const authCommonCss = readText("src/pages/auth/auth-common.css");
  assert.match(authCommonCss, /@supports\s*\(color:\s*oklch\(from red min\(l,\s*0\.43\) c h\)\)\s*and\s*\(color:\s*light-dark\(white,\s*black\)\)/);
  assert.match(authCommonCss, /--auth-link-color:\s*oklch\(from var\(--color-primary\) min\(l,\s*0\.43\) c h\)/);
  assert.match(authCommonCss, /\.halo-form\s+\.form-item-extra-link\s*\{[^}]*color:\s*var\(--auth-link-color\)/s);
  // 禁止 @supports 之外出现裸 oklch(from ...)（防止不支持 CSS Relative Color Syntax 的基线浏览器隐形）
  for (const file of walk("src", (p) => p.endsWith(".css") && !p.endsWith(".min.css"))) {
    const css = readFileSync(file, "utf8").replace(/@supports\s*\(color:\s*oklch\(from[\s\S]*?\n\}/g, "");
    assert.equal(
      /oklch\(from\b/.test(css),
      false,
      `${rel(file)}: unguarded oklch(from ...) outside @supports`,
    );
  }
  // 真实复算 35 套 DaisyUI 主题在 sRGB 截断下的 WCAG AA (>= 4.5:1) 对比度（同时验证 color-mix 回退与主分支）
  const parseOklch = (str) => {
    const m = String(str).match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)/);
    assert.ok(m, `无法解析 oklch 颜色: ${str}`);
    const L = m[2] === "%" ? Number(m[1]) / 100 : Number(m[1]);
    const C = Number(m[3]);
    const H = (Number(m[4]) * Math.PI) / 180;
    return { L, a: C * Math.cos(H), b: C * Math.sin(H) };
  };
  const toLinearSrgb = (L, a, b) => {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;
    const l = l_ ** 3;
    const m = m_ ** 3;
    const s = s_ ** 3;
    return [
      Math.min(1, Math.max(0, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
      Math.min(1, Math.max(0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
      Math.min(1, Math.max(0, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
    ];
  };
  const contrastRatio = (c1, c2) => {
    const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const l1 = lum(c1);
    const l2 = lum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const themeEntries = Object.entries(daisyuiPalettes);
  assert.ok(themeEntries.length >= 35, `expected >= 35 DaisyUI themes, got ${themeEntries.length}`);
  const lightBtnBlock = authCommonCss.match(/:root:is\(([\s\S]*?)\)\s*\{\s*--auth-btn-bg-start:\s*color-mix\(in oklab,\s*var\(--color-primary\)\s*85%,\s*black\);\s*--auth-btn-bg-end:\s*color-mix\(in oklab,\s*var\(--color-primary\)\s*75%,\s*black\);/);
  assert.ok(lightBtnBlock, "auth-common.css must define light primary-content button polarity selector block");
  const lightBtnThemes = new Set([...lightBtnBlock[1].matchAll(/\[data-theme="([^"]+)"\]/g)].map((m) => m[1]));
  const linToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

  for (const [name, palette] of themeEntries) {
    const isDark = palette["color-scheme"] === "dark";
    const p = parseOklch(palette["--color-primary"]);
    const pc = parseOklch(palette["--color-primary-content"]);
    const bc = parseOklch(palette["--color-base-content"]);
    const mixW = isDark ? 0.45 : 0.2;
    const fallbackFg = toLinearSrgb(p.L * mixW + bc.L * (1 - mixW), p.a * mixW + bc.a * (1 - mixW), p.b * mixW + bc.b * (1 - mixW));
    const primaryFg = toLinearSrgb(isDark ? Math.max(p.L, 0.76) : Math.min(p.L, 0.43), p.a, p.b);
    for (const surface of ["--color-base-100", "--color-base-200"]) {
      const bg = parseOklch(palette[surface]);
      const bgRgb = toLinearSrgb(bg.L, bg.a, bg.b);
      assert.ok(
        contrastRatio(fallbackFg, bgRgb) >= 4.5,
        `auth link fallback contrast < 4.5 on ${name} ${surface}: ${contrastRatio(fallbackFg, bgRgb).toFixed(2)}`,
      );
      assert.ok(
        contrastRatio(primaryFg, bgRgb) >= 4.5,
        `auth link primary contrast < 4.5 on ${name} ${surface}: ${contrastRatio(primaryFg, bgRgb).toFixed(2)}`,
      );
    }
    // 认证主按钮 / split 品牌区渐变（起点 / OKLab 中点 / sRGB 中点 / 终点）35 套主题 WCAG AA (>= 4.5:1)
    const pcRgb = toLinearSrgb(pc.L, pc.a, pc.b);
    const isLightBtnFg = lightBtnThemes.has(name);
    const btnStartOklab = isLightBtnFg
      ? { L: p.L * 0.85, a: p.a * 0.85, b: p.b * 0.85 }
      : { L: p.L, a: p.a, b: p.b };
    const btnEndOklab = isLightBtnFg
      ? { L: p.L * 0.75, a: p.a * 0.75, b: p.b * 0.75 }
      : { L: p.L * 0.9 + 0.1, a: p.a * 0.9, b: p.b * 0.9 };
    const startRgb = toLinearSrgb(btnStartOklab.L, btnStartOklab.a, btnStartOklab.b);
    const endRgb = toLinearSrgb(btnEndOklab.L, btnEndOklab.a, btnEndOklab.b);
    const midOklabRgb = toLinearSrgb(
      (btnStartOklab.L + btnEndOklab.L) / 2,
      (btnStartOklab.a + btnEndOklab.a) / 2,
      (btnStartOklab.b + btnEndOklab.b) / 2,
    );
    const midSrgbRgb = startRgb.map((c, idx) => srgbToLin((linToSrgb(c) + linToSrgb(endRgb[idx])) / 2));
    for (const [stop, bgRgb] of [
      ["start", startRgb],
      ["mid-oklab", midOklabRgb],
      ["mid-srgb", midSrgbRgb],
      ["end", endRgb],
    ]) {
      assert.ok(
        contrastRatio(pcRgb, bgRgb) >= 4.5,
        `auth button contrast < 4.5 on ${name} (${stop}): ${contrastRatio(pcRgb, bgRgb).toFixed(2)}`,
      );
    }
  }
  assert.equal(/class="[^"]*\btext-primary\b/.test(readText("templates/login.html")), false, "login.html links should use .auth-link");
  assert.equal(/class="[^"]*\btext-primary\b/.test(readText("templates/login_local.html")), false, "login_local.html links should use .auth-link");
  assert.equal(/class="[^"]*\btext-primary\b/.test(readText("templates/signup.html")), false, "signup.html links should use .auth-link");

  const baseCssNoComments = readText("src/common/css/base.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(
    /footer\[data-sky-footer\][^}]*content-visibility/.test(baseCssNoComments),
    false,
    "footer[data-sky-footer] 禁止启用 content-visibility，否则会截断 .ncm-capsule 与 <halo:footer /> 的 fixed 定位",
  );
  const criticalCssNoComments = readText("templates/modules/critical-css.html").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(
    /img\[loading="lazy"\]\s*\{/.test(criticalCssNoComments),
    false,
    "critical-css.html 禁止对未标记 data-sky-img=pending 的 img[loading=lazy] 设置全局 opacity:0",
  );

  // Issue #46 回归守卫：表格必须保持 display: table 并由滚动容器承载，行内 code 禁止 white-space: nowrap
  const docCssNoComments = docCss.replace(/\/\*[\s\S]*?\*\//g, "");
  const richContentNoComments = readText("src/common/css/rich-content.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(
    /\btable\s*\{[^}]*display\s*:\s*block/i.test(docCssNoComments),
    false,
    "doc.css 禁止将 table 设为 display: block，以免破坏表格满宽布局导致右侧留白",
  );
  assert.equal(
    /\btable\s*\{[^}]*display\s*:\s*block/i.test(richContentNoComments),
    false,
    "rich-content.css 禁止将 table 设为 display: block，以免破坏表格满宽布局导致右侧留白",
  );
  assert.match(
    richContentNoComments,
    /:is\(\.sky-table-wrap,\s*\.tableWrapper\)\s*\{[^}]*overflow-x:\s*auto/s,
    "rich-content.css 必须为 .sky-table-wrap / .tableWrapper 容器启用 overflow-x: auto",
  );
  assert.match(
    richContentNoComments,
    /:is\(\.sky-table-wrap,\s*\.tableWrapper\)\s*>\s*table\s*\{[^}]*display:\s*table;[^}]*width:\s*100%;[^}]*min-width:\s*100%;[^}]*max-width:\s*none;/s,
    "rich-content.css 容器内 table 必须保持 display: table; width: 100%; min-width: 100%; max-width: none;",
  );

  const inlineCodeRule = richContentNoComments.match(/:is\(#article-content,\s*\.sky-rich-content\)\s+code\s*\{([^}]*)\}/);
  assert.ok(inlineCodeRule, "rich-content.css 必须定义行内 code 样式块");
  assert.equal(/white-space\s*:\s*nowrap/.test(inlineCodeRule[1]), false, "rich-content.css 行内 code 禁止 white-space: nowrap");
  assert.match(inlineCodeRule[1], /white-space\s*:\s*normal/, "rich-content.css 行内 code 必须使用 white-space: normal");
  assert.match(inlineCodeRule[1], /overflow-wrap\s*:\s*anywhere/, "rich-content.css 行内 code 必须使用 overflow-wrap: anywhere");

  const preCodeRule = richContentNoComments.match(/:is\(#article-content,\s*\.sky-rich-content\)\s+pre\s+code\s*\{([^}]*)\}/);
  assert.ok(preCodeRule, "rich-content.css 必须定义 pre code 样式块");
  assert.match(preCodeRule[1], /white-space\s*:\s*inherit/, "rich-content.css pre code 必须重置 white-space: inherit");
  assert.match(preCodeRule[1], /overflow-wrap\s*:\s*normal/, "rich-content.css pre code 必须重置 overflow-wrap: normal");
  assert.match(preCodeRule[1], /word-break\s*:\s*normal/, "rich-content.css pre code 必须重置 word-break: normal");

  const articleContentJs = readText("src/static/js/article-content.js");
  for (const token of ["wrapResponsiveTables", "sky-table-wrap", "tableWrapper", "shop-product-content__specs"]) {
    assert.ok(articleContentJs.includes(token), `article-content.js 缺少表格容器适配逻辑: ${token}`);
  }

  // <summary> 禁止嵌套交互元素（避免键盘/读屏可访问性与 DevTools Issues 告警），Docsme 目录树链接与折叠按钮须并列
  const interactiveInsideSummaryRe = /<(?:a|button|input|select|textarea)\b/i;
  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "");
    for (const m of html.matchAll(/<summary\b(?:"[^"]*"|'[^']*'|[^>"'])*>([\s\S]*?)<\/summary>/gi)) {
      assert.equal(
        interactiveInsideSummaryRe.test(m[1]),
        false,
        `${rel(file)}: <summary> 内禁止嵌套交互元素 (a/button/input/select/textarea)`,
      );
    }
  }
  const docContentHtml = readText("templates/modules/doc-content.html").replace(/<!--[\s\S]*?-->/g, "");
  assert.ok(docContentHtml.includes("doc-nav-folder-toggle"), "doc-content.html 必须使用独立 .doc-nav-folder-toggle 折叠按钮");
  assert.equal(
    /<summary\b(?:"[^"]*"|'[^']*'|[^>"'])*>[\s\S]*?doc-nav-folder-link[\s\S]*?<\/summary>/i.test(docContentHtml),
    false,
    "doc-content.html 禁止在 <summary> 内嵌套 .doc-nav-folder-link",
  );
});

test("SITE-PBT 17. 风向 degToDir 全实数域安全与热力图分页终止性 (240 cases)", async () => {
  const rng = createRng(SEED ^ 0x717);

  for (let i = 0; i < 240; i += 1) {
    const angle = (rng.next() - 0.5) * 2880;
    const out = degToDir(rng.bool(0.25) ? String(angle) : angle);
    assert.equal(typeof out, "string");
    assert.ok(out.endsWith("风"), `degToDir(${angle}) returned unexpected "${out}"`);
  }
  for (const invalid of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "abc"]) {
    assert.equal(degToDir(invalid), "");
  }

  const now = new Date("2026-06-15T12:00:00Z");
  const makePost = (name, visible = "PUBLIC") => ({
    metadata: { name },
    spec: { title: name, slug: name, publishTime: "2026-06-10T10:00:00Z", visible, publish: true, deleted: false },
    status: { hideFromList: false },
  });
  const okJson = (body) => Promise.resolve({ ok: true, status: 200, json: async () => body });

  let repeatCalls = 0;
  await assert.rejects(
    () =>
      fetchAnnualPublicPosts({
        now,
        fetchImpl: () => {
          repeatCalls += 1;
          return okJson({ items: [makePost("p-1")], hasNext: true });
        },
      }),
    /分页状态不一致/,
  );
  assert.equal(repeatCalls, 2);

  const mixedPages = [
    { items: [makePost("pub-1", "PUBLIC")], hasNext: true },
    { items: [makePost("priv-2", "PRIVATE"), makePost("priv-3", "PRIVATE")], hasNext: true },
    { items: [makePost("pub-4", "PUBLIC")], hasNext: false },
  ];
  const collected = await fetchAnnualPublicPosts({
    now,
    fetchImpl: (url) => {
      const p = Number(new URL(url, "https://example.test").searchParams.get("page"));
      return okJson(mixedPages[p - 1]);
    },
  });
  assert.deepEqual(
    collected.map((p) => p.name),
    ["pub-1", "pub-4"],
  );

  let maxCalls = 0;
  await assert.rejects(
    () =>
      fetchAnnualPublicPosts({
        now,
        fetchImpl: () => {
          maxCalls += 1;
          return okJson({ items: [makePost(`uniq-${maxCalls}`)], hasNext: true });
        },
      }),
    /分页状态不一致/,
  );
  assert.equal(maxCalls, 100);
});

test("年度热力图复用同日请求，单独取消、失败重试、过期和跨日互不干扰", async (t) => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const now = new Date(2026, 5, 15, 12);
  const requests = [];
  const fetchImpl = async (_, { signal }) => {
    requests.push(signal);
    return { ok: true, json: async () => ({ items: [], hasNext: false }) };
  };
  const load = (signal) => fetchAnnualPublicPosts({ now, fetchImpl, signal });
  const first = new AbortController();
  const pending = load(first.signal);
  const other = load(new AbortController().signal);
  first.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.deepEqual(await other, []);
  assert.equal(requests[0].aborted, false);
  await load();
  assert.equal(requests.length, 1);
  clock += 30_000;
  await load();
  assert.equal(requests.length, 2);
  now.setDate(now.getDate() + 1);
  await load();
  assert.equal(requests.length, 3);

  let calls = 0;
  let abandonedSignal;
  const retry = (signal) => fetchAnnualPublicPosts({ now, signal, fetchImpl: unreliable });
  async function unreliable(url, { signal }) {
    calls++;
    if (calls === 1) {
      abandonedSignal = signal;
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    }
    if (calls === 2) return { ok: false, status: 503 };
    return fetchImpl(url, { signal });
  }
  const last = new AbortController();
  const abandoned = retry(last.signal);
  last.abort();
  await assert.rejects(abandoned, { name: "AbortError" });
  assert.equal(abandonedSignal.aborted, true);
  await assert.rejects(retry(), /503/);
  assert.deepEqual(await retry(), []);
  assert.equal(calls, 3);
});

test("热力图按 Halo 归档日计数，缺失或无效标签回退至本地日期", async () => {
  const makePost = (name, day) => ({
    metadata: {
      name,
      labels: day ? {
        "content.halo.run/archive-year": "2026",
        "content.halo.run/archive-month": "02",
        "content.halo.run/archive-day": day,
      } : {},
    },
    spec: { publishTime: "2026-02-02T16:30:00Z", publish: true, visible: "PUBLIC" },
  });
  const items = [makePost("a", "03"), makePost("b", "03"), makePost("c"), makePost("d", "30")];
  const posts = await fetchAnnualPublicPosts({
    now: new Date(2026, 1, 8),
    fetchImpl: async () => ({ ok: true, json: async () => ({ items, hasNext: false }) }),
  });
  const fallback = localDateKey(items[0].spec.publishTime);
  assert.deepEqual(posts.map((p) => p.dateKey), ["2026-02-03", "2026-02-03", fallback, fallback]);
});

function installWidgetGlobals(t, globals) {
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]);
  }
}

test("桌面子菜单方向键循环，保留组合键及已移走的焦点", (t) => {
  const trigger = {};
  const page = { activeElement: trigger };
  installWidgetGlobals(t, { document: page });
  const items = [0, 1, 2].map(() => ({ focus() { page.activeElement = this; } }));
  const menu = createDesktopMenu();
  menu.$refs = { trigger, menu: { querySelectorAll: () => items } };
  menu.$dispatch = () => {};
  let flush;
  menu.$nextTick = callback => { flush = callback; };
  const press = (key, modifiers = {}) => {
    let prevented = false;
    flush = undefined;
    menu.navigate({ key, target: page.activeElement, ...modifiers, preventDefault() { prevented = true; } });
    return prevented;
  };
  assert.equal(press("Home"), false);
  for (const [key, index] of [["ArrowUp", 2], ["ArrowDown", 0], ["ArrowDown", 1], ["End", 2], ["Home", 0]]) {
    assert.equal(press(key), true);
    flush();
    assert.equal(page.activeElement, items[index]);
  }
  assert.equal(press("End", { ctrlKey: true }), false);
  assert.equal(press("ArrowUp", { altKey: true }), false);
  assert.equal(press("ArrowDown"), true);
  page.activeElement = trigger;
  flush();
  assert.equal(page.activeElement, trigger);
});

test("桌面子菜单悬停不抢键盘焦点，重新展开回到顶部，Esc 取消待展开项", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const item = { closest: () => true };
  const outside = { closest: () => null };
  const page = { activeElement: item };
  installWidgetGlobals(t, { document: page });

  const menu = createDesktopMenu();
  const list = { scrollTop: 134 };
  menu.$refs = { menu: list, trigger: { focus() { page.activeElement = this; } } };
  menu.$root = { contains: target => target === item };
  let opens = 0;
  menu.$dispatch = () => { opens++; };
  menu.pointer(true, "mouse");
  t.mock.timers.tick(200);
  assert.equal(opens, 0);

  page.activeElement = outside;
  menu.pointer(true, "mouse");
  t.mock.timers.tick(200);
  assert.equal(opens, 1);
  assert.equal(list.scrollTop, 0);
  menu.dismiss({ target: outside });
  assert.equal(menu.hovering, false);
  assert.equal(page.activeElement, outside);

  menu.pointer(true, "mouse");
  menu.dismiss({ target: outside, defaultPrevented: true });
  t.mock.timers.tick(200);
  assert.equal(opens, 1);
  menu.pin();
  page.activeElement = item;
  menu.dismiss({ target: item, preventDefault() {} });
  assert.equal(menu.open, false);
  assert.equal(page.activeElement, menu.$refs.trigger);
});

test("Steam 侧栏按接口缓存，离页保留成功项，命中不续期，取消后不写入", async (t) => {
  const entries = new Map();
  const writes = [];
  const requests = [];
  const pending = Promise.withResolvers();
  installWidgetGlobals(t, {
    localStorage: {
      getItem: key => entries.get(key) ?? null,
      setItem(key, value) { writes.push(key); entries.set(key, value); },
    },
    async fetch(url) {
      const key = url.split("/").at(-1);
      requests.push(key);
      if (key === "badges" && requests.length === 3) return pending.promise;
      return Response.json(key === "badges" ? [] : { name: key });
    },
  });
  let create;
  registerSteamCard({ data(_, factory) { create = factory; } });
  const first = create();
  const loading = first.loadData();
  await new Promise(resolve => setImmediate(resolve));
  first.destroy();
  pending.resolve(Response.json([{ name: "late" }]));
  await loading;
  assert.deepEqual(writes.sort(), ["sky_steam_cache_profile", "sky_steam_cache_stats"]);
  assert.equal(first.profile, null);

  const next = create();
  await next.loadData();
  assert.deepEqual(requests, ["profile", "stats", "badges", "badges"]);
  assert.equal(writes.length, 3);
  assert.equal(next.profile.name, "profile");
  assert.deepEqual(next.badges, []);
  next.destroy();
});

test("天气卡折叠时仅自动背景触发加载，展开、反复进出和销毁不会重复请求", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const motion = Object.assign(new EventTarget(), { matches: false });
  const page = Object.assign(new EventTarget(), { hidden: false });
  let background;
  let observe;
  page.getElementById = (id) => (id === "weather-effect-root" ? background : null);
  const globals = {
    document: page,
    window: { matchMedia: () => motion },
    IntersectionObserver: class {
      constructor(callback) {
        observe = (width, isIntersecting) => callback([{ boundingClientRect: { width }, isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  };
  installWidgetGlobals(t, globals);
  for (const source of [null, "manual", "widget"]) {
    background = source && { dataset: { weatherSource: source } };
    const card = welcomeWeatherCard();
    let loads = 0;
    let paused;
    card.$el = {
      dataset: { weatherProvider: "auto" },
      querySelectorAll: () => [],
      toggleAttribute: (_, value) => { paused = value; },
    };
    card.loadWeather = () => { loads++; };
    card.init();
    observe(0, false);
    t.mock.timers.tick(2500);
    assert.equal(loads, source === "widget" ? 1 : 0);
    assert.equal(paused, true);
    observe(300, true);
    assert.equal(paused, false);
    observe(300, false);
    assert.equal(paused, true);
    observe(300, true);
    t.mock.timers.tick(2500);
    assert.equal(loads, 1);
    card.destroy();
    observe(0, false);
    assert.equal(paused, false);
  }
});

test("在线访客离屏、隐藏和销毁均暂停，榜单弹层及返回按缓存期限刷新", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_800_000_000_000 });
  const page = Object.assign(new EventTarget(), { hidden: false });
  const dialog = Object.assign(new EventTarget(), { open: false });
  let observe;
  let disconnected = false;
  const calls = [];
  const requestSignals = [];
  const globals = {
    document: page,
    location: new URL("https://example.test/"),
    IntersectionObserver: class {
      constructor(callback, options) {
        assert.equal(options.rootMargin, "480px 0px");
        observe = (isIntersecting) => callback([{ isIntersecting }]);
      }
      observe() {}
      disconnect() { disconnected = true; }
    },
  };
  installWidgetGlobals(t, globals);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const summary = url.endsWith("/summary");
    calls.push(summary ? "summary" : "ranking");
    requestSignals.push(options?.signal);
    return { ok: true, json: async () => summary ? { total: 1 } : [{ uri: "/", count: 1 }] };
  });
  const advance = async (ms) => {
    t.mock.timers.tick(ms);
    await new Promise((resolve) => setImmediate(resolve));
  };
  const card = onlineStats();
  card.$el = { dataset: {}, querySelector: () => dialog };
  card.$refs = { rankingDialog: dialog };
  card.init();
  await advance(60_000);
  assert.deepEqual(calls, []);
  observe(true);
  await advance(0);
  assert.deepEqual(calls, ["summary", "ranking"]);
  const initial = card.hotPages;
  assert.equal(initial.length, 1);
  observe(false);
  await advance(15_000);
  observe(true);
  await advance(14_999);
  assert.equal(calls.length, 2);
  await advance(1);
  assert.equal(calls.length, 4);
  assert.equal(card.hotPages, initial, "相同榜单不替换数组");
  observe(false);
  await advance(66_000);
  assert.equal(calls.length, 4);
  observe(true);
  observe(true);
  await advance(0);
  assert.equal(calls.length, 6);
  dialog.open = true;
  observe(false);
  await advance(30_000);
  assert.equal(calls.length, 8);
  dialog.open = false;
  dialog.dispatchEvent(new Event("close"));
  await advance(30_000);
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  observe(true);
  await advance(30_000);
  assert.equal(calls.length, 8);
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  await advance(0);
  assert.equal(calls.length, 10);
  card.destroy();
  assert.equal(disconnected, true);
  assert.ok(requestSignals.length > 0 && requestSignals.every((signal) => signal instanceof AbortSignal));
  await advance(60_000);
  assert.equal(calls.length, 10);
});

test("在线访客共享请求仅在最后等待者离页时取消，且同 tick 新页不会误显示错误态", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_800_001_000_000 });
  const page = Object.assign(new EventTarget(), { hidden: false });
  const dialog = Object.assign(new EventTarget(), { open: false });
  const globals = {
    document: page,
    location: new URL("https://example.test/"),
    IntersectionObserver: undefined,
  };
  installWidgetGlobals(t, globals);
  const pendingRequests = [];
  t.mock.method(globalThis, "fetch", (url, options) => {
    return new Promise((resolve, reject) => {
      const record = { url, signal: options?.signal, aborted: false, resolve };
      options?.signal?.addEventListener("abort", () => {
        record.aborted = true;
        reject(new DOMException("Aborted", "AbortError"));
      }, { once: true });
      pendingRequests.push(record);
    });
  });

  const makeCard = () => {
    const card = onlineStats();
    card.$el = { dataset: { showHotPages: "false" }, querySelector: () => dialog };
    card.$refs = { rankingDialog: dialog };
    return card;
  };

  // 1. 两个实例共用进行中请求：仅销毁 A 不会中断 B
  const cardA = makeCard();
  const cardB = makeCard();
  const loadA = cardA.loadSummary();
  const loadB = cardB.loadSummary();
  assert.equal(pendingRequests.length, 1);
  cardA.destroy();
  assert.equal(pendingRequests[0].aborted, false, "仍有等待者 B 时不应取消共享请求");
  pendingRequests[0].resolve({ ok: true, json: async () => ({ total: 5 }) });
  await Promise.all([loadA, loadB]);
  assert.equal(cardB.total, 5);
  assert.equal(cardB.error, false);
  cardB.destroy();

  // 2. 唯一等待者 C 在请求进行中销毁触发取消；同 tick 挂载 D 发起全新请求并成功展示
  t.mock.timers.tick(60_000);
  const cardC = makeCard();
  const loadC = cardC.loadSummary();
  assert.equal(pendingRequests.length, 2);
  cardC.destroy();
  assert.equal(pendingRequests[1].aborted, true, "最后等待者销毁时应立即取消进行中请求");
  const cardD = makeCard();
  const loadD = cardD.loadSummary();
  assert.equal(pendingRequests.length, 3, "同 tick 新页应发起全新请求而非复用已取消请求");
  pendingRequests[2].resolve({ ok: true, json: async () => ({ total: 8 }) });
  await Promise.all([loadC, loadD]);
  assert.equal(cardD.total, 8);
  assert.equal(cardD.error, false);
  cardD.destroy();
});

test("SITE-PBT 18. ttl-cache 隐私模式 SecurityError/边界语义与 links createTaskSignal 超时判别", async () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
    assert.equal(readTtlCache("k"), null);
    assert.equal(writeTtlCache("k", { ok: true }, 1000), false);
    assert.doesNotThrow(() => removeCacheKey("k"));
    const restricted = createPrefixedTtlCache("sky_test", 1000);
    assert.equal(restricted.get("a"), null);
    assert.equal(restricted.set("a", 1), false);
    assert.doesNotThrow(() => restricted.remove("a"));

    delete globalThis.localStorage;
    assert.equal(readTtlCache("k"), null);
    assert.equal(writeTtlCache("k", "v", 1000), false);
    assert.doesNotThrow(() => removeCacheKey("k"));
    assert.equal(restricted.get("b"), null);
    assert.equal(restricted.set("b", "x"), false);
    assert.doesNotThrow(() => restricted.remove("b"));
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, "localStorage", originalDescriptor);
    } else {
      delete globalThis.localStorage;
    }
  }

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };

  for (const falsy of [false, 0, ""]) {
    assert.equal(writeTtlCache("falsy", falsy, 100, { storage: mockStorage, now: 1000 }), true);
    assert.equal(readTtlCache("falsy", { storage: mockStorage, now: 1100 }), falsy);
    assert.equal(readTtlCache("falsy", { storage: mockStorage, now: 1101 }), null);
    assert.equal(store.has("falsy"), false);
  }

  assert.equal(
    writeTtlCache("ts_spread", { temp: 22, ok: true }, 0, {
      storage: mockStorage,
      timestamp: true,
      spread: true,
      now: 5000,
    }),
    true,
  );
  assert.deepEqual(readTtlCache("ts_spread", { storage: mockStorage, maxAgeMs: 500, valueKey: null, now: 5500 }), {
    temp: 22,
    ok: true,
    timestamp: 5000,
  });
  assert.equal(readTtlCache("ts_spread", { storage: mockStorage, maxAgeMs: 500, valueKey: null, now: 5501 }), null);
  assert.equal(store.has("ts_spread"), false);

  for (const corrupt of ["{broken", "[]", "null", '"str"']) {
    store.set("bad", corrupt);
    assert.equal(readTtlCache("bad", { storage: mockStorage, now: 1000 }), null);
    assert.equal(store.has("bad"), false);
  }

  // links createTaskSignal / resolveTaskError: 区分超时、手动取消与父级离页取消
  const manualTask = createTaskSignal(5000);
  try {
    manualTask.controller.abort();
    assert.equal(manualTask.isTimedOut(), false);
    const abortErr = new DOMException("Aborted", "AbortError");
    assert.equal(resolveTaskError(abortErr, manualTask), abortErr);
  } finally {
    manualTask.dispose();
  }

  const parent = new AbortController();
  const parentTask = createTaskSignal(5000, parent.signal);
  try {
    parent.abort();
    assert.equal(parentTask.isTimedOut(), false);
  } finally {
    parentTask.dispose();
  }

  const timedTask = createTaskSignal(20);
  try {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 60));
    assert.equal(timedTask.isTimedOut(), true);
    const resolved = resolveTaskError(new DOMException("Late abort", "AbortError"), timedTask);
    assert.equal(resolved.name, "TimeoutError");
  } finally {
    timedTask.dispose();
  }
});

test("SITE-PBT 19. 首页天气背景 V5 离线天文推演、微世界 DNA、调试守卫与背景严格边界", () => {
  assert.equal(resolveWeatherSource("manual"), "manual");
  assert.equal(resolveWeatherSource("widget"), "widget");
  assert.equal(resolveWeatherSource(undefined), "widget");
  assert.equal(resolveWeatherSource("invalid"), "widget");

  assert.equal(resolveWeatherWorldMode("daily"), "daily");
  assert.equal(resolveWeatherWorldMode("COAST"), "coast");
  assert.equal(resolveWeatherWorldMode("unknown"), "daily");
  assert.equal(resolveWeatherStyle("storybook"), "storybook");
  assert.equal(resolveWeatherStyle("qclay"), "qclay");
  assert.equal(resolveWeatherStyle("other"), "qclay");

  for (const type of WEATHER_TYPES) {
    assert.equal(isValidWeatherType(type), true);
    assert.equal(normalizeWeatherBg(type), type);
  }
  assert.equal(normalizeWeatherBg("rain"), "rainy");
  assert.equal(normalizeWeatherBg("snow"), "snowy");
  assert.equal(normalizeWeatherBg("fog"), "foggy");
  assert.equal(normalizeWeatherBg("sunset"), "dusk");
  assert.equal(normalizeWeatherBg("sunny injected", "cloudy"), "cloudy");
  assert.equal(isValidWeatherType("<script>"), false);
  assert.equal(isValidWeatherType(""), false);

  // 微世界 DNA：纯域名+日期确定性计算，不依赖任何地理位置字段
  const dayA = new Date(2026, 5, 10, 14, 0, 0);
  const dna1 = resolveWorldDna({ worldMode: "daily", host: "blog.example.com", now: dayA });
  const dna2 = resolveWorldDna({ worldMode: "daily", host: "blog.example.com", now: dayA });
  assert.deepEqual(dna1, dna2);
  assert.ok(["left", "right"].includes(dna1.side));
  const explicitCoast = resolveWorldDna({ worldMode: "coast", host: "blog.example.com", now: dayA });
  assert.equal(explicitCoast.world, "coast");
  const siteStable = resolveWorldDna({ worldMode: "site", host: "blog.example.com", now: dayA });
  const siteNextDay = resolveWorldDna({ worldMode: "site", host: "blog.example.com", now: new Date(2026, 5, 11) });
  assert.equal(siteStable.world, siteNextDay.world);
  assert.equal(siteStable.seed, siteNextDay.seed);

  // Intl 时区纬度估算 + 日出日落窗口 + 月相 + 季节霜冻
  assert.ok(estimateLatitudeFromTimezone("Australia/Sydney") < 0);
  assert.ok(estimateLatitudeFromTimezone("Europe/Stockholm") > 50);
  assert.equal(estimateLatitudeFromTimezone("Asia/Shanghai"), 32);

  const winterSolar = computeSolarWindow(new Date(2026, 11, 21), 40);
  const summerSolar = computeSolarWindow(new Date(2026, 5, 21), 40);
  assert.ok(summerSolar.sunset - summerSolar.sunrise > winterSolar.sunset - winterSolar.sunrise + 3);
  assert.deepEqual(
    computeSolarWindow(new Date(2026, 5, 21), 40, { sunrise: "2026-06-21T05:15", sunset: "2026-06-21T19:45" }),
    { sunrise: 5.25, sunset: 19.75 },
  );

  const moon = computeMoonPhase(new Date(2026, 5, 15));
  assert.ok(moon.cycle >= 0 && moon.cycle < 1);
  assert.ok(moon.illumination >= 0 && moon.illumination <= 1);

  assert.equal(computeSeasonState(new Date(2026, 11, 15), -35, null, "sunny").season, "summer");
  assert.equal(computeSeasonState(new Date(2026, 11, 15), 32, 22, "sunny").season, "spring");
  assert.equal(computeSeasonState(new Date(2026, 11, 15), 32, -2, "snowy").frost, 1);

  const noon = new Date(2026, 11, 9, 12, 0, 0);
  const dusk = new Date(2026, 11, 9, 17, 30, 0);
  const night = new Date(2026, 11, 9, 22, 0, 0);
  assert.equal(defaultWeatherType(noon), "sunny");
  assert.equal(defaultWeatherType(dusk), "dusk");
  assert.equal(defaultWeatherType(night), "night-clear");

  assert.equal(resolveWidgetWeatherType("cloudy", { description: "阴天" }, noon), "overcast");
  assert.equal(resolveWidgetWeatherType("cloudy", { description: "Overcast" }, noon), "overcast");
  assert.equal(resolveWidgetWeatherType("cloudy", { weather_code: 3, description: "多云" }, noon), "overcast");
  assert.equal(resolveWidgetWeatherType("cloudy", { description: "多云" }, noon), "cloudy");
  assert.equal(resolveWidgetWeatherType("sunny", null, dusk), "dusk");
  assert.equal(resolveWidgetWeatherType("sunny", null, noon), "sunny");

  // 有效小时映射：widget 走真实时钟，manual 跨昼夜预览锁定代表时刻
  const stdSolar = { sunrise: 6, sunset: 18 };
  assert.equal(resolveEffectiveHour({ source: "widget", type: "sunny", now: night, solar: stdSolar }), 22);
  assert.equal(resolveEffectiveHour({ source: "manual", type: "night-clear", now: noon, solar: stdSolar }), 22.2);
  assert.ok(resolveEffectiveHour({ source: "manual", type: "sunny", now: night, solar: stdSolar }) > 12);
  assert.ok(resolveEffectiveHour({ source: "manual", type: "dusk", now: noon, solar: stdSolar }) > 17);
  assert.equal(
    resolveEffectiveHour({ source: "widget", type: "sunny", now: noon, solar: stdSolar, debugHour: 7.5 }),
    7.5,
  );

  // 气象解析：null 安全守卫、WMO 分级、中文雨雪强度与东风/西风风向解析
  const lightRain = parseAtmosphereTarget("rainy", { weather_code: null, description: "小雨", wind: "东风 12km/h" });
  const heavyRain = parseAtmosphereTarget("rainy", { weather_code: 65, description: "暴雨", wind: "西风 25km/h" });
  assert.ok(heavyRain.precipIntensity > lightRain.precipIntensity);
  assert.equal(lightRain.windDirX, -1);
  assert.equal(heavyRain.windDirX, 1);
  assert.equal(parseAtmosphereTarget("cloudy", { cloud_cover: 100 }).cloudCount, 6);

  // 调试预览仅在显式开启 debugEnabled 时生效
  assert.deepEqual(
    resolveWeatherDebugParams("?weather_preview=snowy&weather_world=coast&weather_style=storybook&weather_hour=8", false),
    { type: null, world: null, style: null, hour: null },
  );
  assert.deepEqual(
    resolveWeatherDebugParams("?weather_preview=snow&weather_world=coast&weather_style=storybook&weather_hour=8", true),
    { type: "snowy", world: "coast", style: "storybook", hour: 8 },
  );
  assert.equal(resolveWeatherPreviewParam("?weather_preview=snowy", false), null);
  assert.equal(resolveWeatherPreviewParam("?weather_preview=snow", true), "snowy");
  assert.equal(resolveWeatherPreviewParam("?weather_preview=unknown", true), null);

  // 手动模式优先于天气卡缓存；无缓存时零请求进入离线天文默认
  const cached = { weatherBg: "rainy", weather: { temp: 11, wind: "北风 12km/h" } };
  assert.deepEqual(
    resolveInitialWeatherState({ source: "manual", preset: "snowy", cachedRecord: cached, now: noon }),
    { source: "manual", type: "snowy", rawData: null, reason: "manual-preset" },
  );
  assert.equal(
    resolveInitialWeatherState({ source: "manual", preset: "sunny", cachedRecord: cached, now: dusk }).type,
    "sunny",
  );
  assert.equal(
    resolveInitialWeatherState({ source: "widget", preset: "snowy", cachedRecord: cached, now: noon }).type,
    "rainy",
  );
  assert.deepEqual(
    resolveInitialWeatherState({ source: "widget", preset: "snowy", cachedRecord: null, now: night }),
    { source: "widget", type: "night-clear", rawData: null, reason: "astronomy-default" },
  );
  assert.equal(
    resolveInitialWeatherState({ source: "manual", preset: "snowy", debugPreview: "stormy", now: noon }).type,
    "stormy",
  );

  // settings.yaml 与 index/layout.html 覆盖全部 WEATHER_TYPES / WEATHER_WORLD_MODES / WEATHER_STYLES
  const settingsRaw = readText("settings.yaml");
  const presetBlock = sliceBetween(settingsRaw, "index_background_settings_weather_preset_field", "# 蒙版渐变设置");
  for (const type of WEATHER_TYPES) {
    assert.ok(presetBlock.includes(`value: ${type}`), `settings.yaml weather_preset missing option: ${type}`);
  }
  const worldBlock = sliceBetween(settingsRaw, "index_background_settings_weather_world_field", "# 蒙版渐变设置");
  for (const worldMode of WEATHER_WORLD_MODES) {
    assert.ok(worldBlock.includes(`value: ${worldMode}`), `settings.yaml weather_world missing option: ${worldMode}`);
  }
  for (const style of WEATHER_STYLES) {
    assert.ok(worldBlock.includes(`value: ${style}`), `settings.yaml weather_style missing option: ${style}`);
  }

  const layoutRaw = readText("templates/modules/index/layout.html");
  for (const type of WEATHER_TYPES) {
    assert.ok(
      layoutRaw.includes(`indexWeatherPresetRaw == '${type}'`),
      `index/layout.html whitelist missing weather type: ${type}`,
    );
  }
  for (const worldMode of WEATHER_WORLD_MODES) {
    assert.ok(
      layoutRaw.includes(`indexWeatherWorldRaw == '${worldMode}'`),
      `index/layout.html whitelist missing weather world: ${worldMode}`,
    );
  }
  const styleLine = layoutRaw.split("\n").find((line) => line.includes("indexWeatherStyle =")) || "";
  for (const style of WEATHER_STYLES) {
    assert.ok(styleLine.includes(`'${style}'`), `index/layout.html whitelist missing weather style: ${style}`);
  }

  // 严格背景边界：不跟暗亮色、不覆写前景 .moment-card / #subtitle、非天气站零首屏加载 weather-effects
  const weatherCss = readText("src/static/css/index-weather-effects.css");
  assert.equal(weatherCss.includes("data-color-scheme"), false);
  assert.equal(weatherCss.includes(".moment-card"), false);
  assert.equal(weatherCss.includes("#subtitle"), false);

  const indexEntryJs = readText("src/pages/index/index.js");
  assert.equal(indexEntryJs.includes('from "./weather-effects.js"'), false);
  assert.ok(indexEntryJs.includes('import("./weather-effects.js")'));
});

test("SITE-PBT 20. 全站侧边栏双向粘滞状态机不变量与共享外壳统一守卫 (200 cases)", () => {
  // 1. 七个标准博客双栏模板统一复用 modules/widgets/sidebar :: rail，且容器断点页已接入 data-sky-sticky-sidebar
  const unifiedTemplates = [
    "templates/modules/index/content.html",
    "templates/modules/post/content.html",
    "templates/modules/archives/content.html",
    "templates/modules/categories/content.html",
    "templates/modules/tags/content.html",
    "templates/modules/author/content.html",
    "templates/modules/moments/content.html",
  ];
  for (const tpl of unifiedTemplates) {
    const html = readText(tpl);
    assert.ok(html.includes("modules/widgets/sidebar :: rail("), `${tpl} must reuse sidebar :: rail`);
  }
  for (const containerTpl of ["templates/modules/links/content.html", "templates/modules/equipments/content.html"]) {
    assert.ok(readText(containerTpl).includes("data-sky-sticky-sidebar"), `${containerTpl} missing data-sky-sticky-sidebar`);
  }
  assert.ok(readText("src/common/js/widgets.js").includes("[data-sky-sticky-sidebar]"));

  // 旧首页孤立门禁选择器严禁复活
  for (const file of [...walk("src", (p) => /\.(?:js|ts|css)$/.test(p)), ...htmlTemplates()]) {
    const content = readFileSync(file, "utf8");
    assert.equal(
      /\bdata-index-sidebar\b|\bdata-sticky-fit\b/.test(content),
      false,
      `legacy sidebar gate resurrected in ${rel(file)}`,
    );
  }

  // Helper: compute resolved sticky/relative offset inside track [0, maxOffset]
  const resolvedOffset = (state, metrics) => {
    const maxOffset = Math.max(0, metrics.trackHeight - metrics.sidebarHeight);
    if (state.mode === "inactive") return 0;
    if (state.mode === "top") return Math.min(maxOffset, Math.max(0, metrics.scrollY + metrics.topGap - metrics.trackTop));
    if (state.mode === "bottom") return Math.min(maxOffset, Math.max(0, metrics.scrollY + state.stickyTop - metrics.trackTop));
    return state.freeOffset;
  };

  // 2. 非激活与短栏/满高行边界确定性校验
  const inactive = stepStickySidebar(
    { mode: "bottom", stickyTop: -400, freeOffset: 200, prevScrollY: 500 },
    { enabled: false, viewportHeight: 900, sidebarHeight: 1576, trackTop: 796, trackHeight: 2585, topGap: 80, scrollY: 500 },
  );
  assert.deepEqual(inactive, { mode: "inactive", stickyTop: null, freeOffset: 0, prevScrollY: 500 });

  const shortBar = stepStickySidebar(
    { mode: "inactive", freeOffset: 0, prevScrollY: 0 },
    { enabled: true, viewportHeight: 900, sidebarHeight: 600, trackTop: 796, trackHeight: 2585, topGap: 80, scrollY: 1200 },
  );
  assert.equal(shortBar.mode, "top");
  assert.equal(shortBar.stickyTop, null);

  const fullTrack = stepStickySidebar(
    { mode: "inactive", freeOffset: 0, prevScrollY: 0 },
    { enabled: true, viewportHeight: 900, sidebarHeight: 3638, trackTop: 796, trackHeight: 3638, topGap: 80, scrollY: 1800 },
  );
  assert.equal(fullTrack.mode, "top");
  assert.equal(fullTrack.stickyTop, null);

  // 3. 长栏下滚 -> 贴底 -> 反向释放 -> 贴顶连续性扫描 + 200 组随机压力验证
  const tallBase = { enabled: true, viewportHeight: 900, sidebarHeight: 1576, trackTop: 796, trackHeight: 2585, topGap: 80, bottomGap: 24 };
  let sim = { mode: "inactive", stickyTop: null, freeOffset: 0, prevScrollY: 0 };
  const modesSeen = new Set();
  let prevOffset = 0;

  for (let y = 0; y <= 2700; y += 40) {
    const metrics = { ...tallBase, scrollY: y };
    sim = stepStickySidebar(sim, metrics);
    modesSeen.add(sim.mode);
    const off = resolvedOffset(sim, metrics);
    assert.ok(off >= -0.5 && off <= 1009.5, `down offset out of track bounds at y=${y}: ${off}`);
    assert.ok(Math.abs(off - prevOffset) <= 41.5, `down discontinuity at y=${y}: ${prevOffset} -> ${off}`);
    prevOffset = off;
  }
  assert.ok(modesSeen.has("bottom"), "tall down-scroll must engage bottom sticky");

  for (let y = 2700; y >= 0; y -= 40) {
    const metrics = { ...tallBase, scrollY: y };
    sim = stepStickySidebar(sim, metrics);
    modesSeen.add(sim.mode);
    const off = resolvedOffset(sim, metrics);
    assert.ok(off >= -0.5 && off <= 1009.5, `up offset out of track bounds at y=${y}: ${off}`);
    assert.ok(Math.abs(off - prevOffset) <= 41.5, `up discontinuity at y=${y}: ${prevOffset} -> ${off}`);
    prevOffset = off;
  }
  assert.ok(modesSeen.has("free") && modesSeen.has("top"), "tall reverse-scroll must pass through free and top modes");

  // 200 cases seeded random jumps & dynamic sidebar height expansions/shrinks
  const rng = createRng(SEED ^ 0x517e5b);
  let randState = { mode: "inactive", stickyTop: null, freeOffset: 0, prevScrollY: 0 };
  for (let i = 0; i < 200; i++) {
    const vh = rng.int(650, 1100);
    const sh = rng.int(500, 2400);
    const trackHeight = sh + rng.int(0, 1800);
    const trackTop = rng.int(80, 820);
    const scrollY = rng.int(0, trackTop + trackHeight + 400);
    const metrics = {
      enabled: rng.bool(0.92),
      viewportHeight: vh,
      sidebarHeight: sh,
      trackTop,
      trackHeight,
      topGap: 80,
      bottomGap: 24,
      scrollY,
      forceReset: rng.bool(0.1),
    };
    randState = stepStickySidebar(randState, metrics);
    assert.ok(["inactive", "top", "bottom", "free"].includes(randState.mode));
    assert.ok(Number.isFinite(randState.freeOffset) && Number.isFinite(randState.prevScrollY));
    const maxOffset = Math.max(0, trackHeight - sh);
    assert.ok(randState.freeOffset >= 0 && randState.freeOffset <= maxOffset + 0.5);
    const off = resolvedOffset(randState, metrics);
    assert.ok(off >= -0.5 && off <= maxOffset + 0.5);
    assert.ok(trackTop + off + sh <= trackTop + trackHeight + 0.5);
  }
});

test("SITE-PBT 21. 首页插件模块整块兼容门控与商店精选商品信息保持可见", () => {
  const settings = readText("settings.yaml");
  const indexContent = readText("templates/modules/index/content.html");
  const widgets = [
    {
      file: "templates/modules/widgets/docs.html",
      plugin: "pluginFinder.available('plugin-docsme', '>=1.11.0')",
      finder: "docsmeProjectsFinder.list(",
      legacy: "Documentation",
      subtitle: "docs_subtitle",
      group: "docs_settings",
      fieldKey: "index_docs_settings_docs_subtitle_field",
      href: "@{/docs}",
      label: "查看全部文档",
    },
    {
      file: "templates/modules/widgets/links.html",
      plugin: "pluginFinder.available('PluginLinks', '>=2.6.0')",
      finder: "linkFinder.groupBy()",
      legacy: "Friends & Partners",
      subtitle: "links_subtitle",
      group: "links_settings",
      fieldKey: "index_links_settings_links_subtitle_field",
      href: "@{/links}",
      label: "查看全部友情链接",
    },
    {
      file: "templates/modules/widgets/gallery.html",
      plugin: "pluginFinder.available('PluginPhotos', '>=2.1.2')",
      finder: "photoFinder.groupBy()",
      legacy: "Focus Moments",
      subtitle: "gallery_subtitle",
      group: "gallery_settings",
      fieldKey: "index_gallery_settings_gallery_subtitle_field",
      href: "@{/photos}",
      label: "查看全部图库",
    },
  ];

  for (const widget of widgets) {
    const html = readText(widget.file);
    assert.ok(
      html.includes(`and ${widget.plugin}`),
      `${widget.file} must gate the whole module on plugin compatibility`,
    );
    assert.ok(html.includes(widget.finder), `${widget.file} must preserve its Finder contract`);
    assert.ok(html.includes(`rawSubtitle != '${widget.legacy}'`));
    assert.ok(html.includes("#strings.trim(#strings.toString("));
    assert.ok(html.includes("modules/widgets/module-heading :: heading("));
    assert.ok(html.includes("${showSubtitle ? rawSubtitle : ''}"));
    assert.ok(html.includes(`${widget.href}, '${widget.label}')`));
    assert.match(settings, new RegExp(`${widget.subtitle}: ""`), `${widget.subtitle} must default to empty`);
    assert.match(settings, new RegExp(`name: ${widget.group}\\s+value:[\\s\\S]*?${widget.subtitle}: ""`));
    assert.match(settings, new RegExp(`key: ${widget.fieldKey}[\\s\\S]*?label: 模块副标题\\s+value: ""`));
    assert.equal(settings.includes(widget.legacy), false, `${widget.legacy} must not remain a settings default`);
  }

  for (const name of ["gallery", "links"]) {
    assert.ok(indexContent.includes(`:: ${name}(context='wide')`));
    assert.ok(readText(`templates/modules/widgets/${name}.html`).includes("${context == 'wide'} ? 'mt-10 lg:mt-16'"));
  }

  const showcase = readText("templates/shop/modules/recommendations.html");
  const indexCss = readText("src/pages/index/index.css");
  const moduleHeading = readText("templates/modules/widgets/module-heading.html");
  const baseCss = readText("src/common/css/base.css");
  assert.ok(moduleHeading.includes('th:if="${!#strings.isEmpty(subtitle)}"') && moduleHeading.includes('th:text="${subtitle}"'));
  assert.ok(moduleHeading.includes('th:href="${href}"') && moduleHeading.includes('th:aria-label="${actionLabel}"') && moduleHeading.includes('th:title="${actionLabel}"'));
  assert.ok(moduleHeading.includes('class="sky-quiet-action sky-quiet-action--forward"'));
  assert.ok(showcase.includes('th:fragment="homeSource"'));
  assert.ok(showcase.includes("modules/widgets/module-heading :: heading("));
  assert.ok(showcase.includes('th:href="@{${item.permalink}}"'), "featured cards must keep their product-detail link");
  assert.ok(showcase.includes('class="sky-hshop-title"') && showcase.includes('class="sky-hshop-price"'));
  assert.ok(showcase.includes('class="sky-hshop-hg-bars"'));
  assert.equal(showcase.includes("sky-hshop-cue"), false, "only one gallery indicator set should be rendered");
  assert.equal(indexCss.includes(".sky-hshop-cue"), false, "obsolete gallery indicator styles must be removed");
  assert.equal(/\.sky-hshop-card:hover[^{}]*\.sky-hshop-info\s*\{[^}]*opacity:\s*0/s.test(indexCss), false);
  assert.equal(/\.sky-hshop-card:hover \.sky-hshop-cover::after\s*\{[^}]*opacity:\s*0/s.test(indexCss), false);
  assert.ok(baseCss.includes(".sky-quiet-action:focus-visible"));
  assert.match(baseCss, /\.sky-quiet-action:not\(\.sky-quiet-action--forward, :disabled\):hover\s*\{[^}]+background-color:/);
  assert.match(baseCss, /\(any-pointer: coarse\)\s*\{\s*\.sky-quiet-action\s*\{\s*inline-size: 44px;\s*block-size: 44px;/);
});

test("SITE-PBT 22. 在线统计的布局选项、预览资源与服务端分发一致", () => {
  const settings = readText("settings.yaml");
  const field = settings.slice(settings.indexOf("name: online_stats_config"), settings.indexOf("name: show_hot_pages"));
  const widget = readText("templates/modules/widgets/online-stats.html");
  const previews = [...field.matchAll(/value: (\w+)\s+attrs:\s*\{\s*dataPreview:\s*\/themes\/theme-sky-blog-1\/assets\/previews\/online-stats\/([\w.-]+)/g)];
  assert.deepEqual(previews.map(([, value]) => value), ["minimal", "devtool", "precision"]);
  assert.match(field, /name: layout\s+[\s\S]*?value: minimal\s+options:/);
  assert.ok(field.includes("src: $option.attrs.dataPreview"));
  for (const [, value, file] of previews) {
    assert.equal(file, value + ".png");
    assert.ok(existsSync(join("src/static/previews/online-stats", file)));
    assert.ok(widget.includes(`'${value}': 'modules/widgets/online-stats/layouts/${value}'`));
  }
});

test("SITE-PBT 23. 富文本懒加载保护 noscript、禁用受限静态类，且商城橱窗/侧栏图片显式懒加载", () => {
  const richContent = readText("templates/modules/rich-content.html");
  assert.ok(richContent.includes("script|style|textarea|template|noscript"), "rich-content.html 必须跳过 noscript 块");
  assert.equal(/T\(java\.util\.Arrays\)/.test(richContent), false, "rich-content.html 不得使用 Thymeleaf 3.1.7 ACL 禁止的 T(java.util.Arrays)");

  const blockSplit = /(?=<(?:script|style|textarea|template|noscript)(?:[\s/>]|$))|(?<=<\/(?:script|style|textarea|template|noscript)\s{0,16}>)/is;
  const protectedRe = /^<(?:script|style|textarea|template|noscript)(?:[\s/>]|$).*/is;
  const lazyRe = /^<img(?=[\s/>])(?=(?:\s+(?!(?:loading|data-no-lazy)(?:[\s=/>]|$))[a-zA-Z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]*))?)*\s*\/?>)/is;
  const asyncRe = /^<img(?=(?:\s+[a-zA-Z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]*))?)*?\s+loading\s*=\s*(?:"lazy"|'lazy'|lazy)(?:[\s/>]|$))(?=(?:\s+(?!decoding(?:[\s=/>]|$))[a-zA-Z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]*))?)*\s*\/?>)/is;
  const transform = (rawHtml, skipLead = 1) => {
    const blocks = rawHtml.split(blockSplit);
    const out = [];
    for (let i = 0; i < blocks.length; i += 1) {
      const block = blocks[i];
      if (!block || protectedRe.test(block) || !/<img/i.test(block)) {
        out.push(block);
        continue;
      }
      const priorText = blocks
        .slice(0, i)
        .join("")
        .replace(/<(?:script|style|textarea|template|noscript)(?:[\s/>]|$).*?<\/(?:script|style|textarea|template|noscript)\s*>/gis, "");
      const priorImgs = (" " + priorText).split(/(?=<img[\s/>])/i).length - 1;
      const blockSkip = Math.max(0, skipLead - priorImgs);
      const blockStartsWithImg = /^<img[\s/>]/i.test(block);
      const imgOffset = blockStartsWithImg ? 0 : 1;
      const chunks = block.split(/(?=<img[\s/>])/i);
      out.push(
        chunks
          .map((chunk, idx) =>
            idx < blockSkip + imgOffset
              ? chunk
              : chunk
                  .replace(lazyRe, '<img loading="lazy"')
                  .replace(asyncRe, '<img decoding="async"'),
          )
          .join(""),
      );
    }
    return out.join("");
  };
  const first = '<img src="/a.png">';
  const second = '<img src="/b.png">';
  const lazyFirst = '<img decoding="async" loading="lazy" src="/a.png">';
  const lazySecond = '<img decoding="async" loading="lazy" src="/b.png">';
  assert.equal(transform(first, 0), lazyFirst);
  assert.equal(transform(first + second, 1), first + lazySecond);
  const style = "<style>p { color: red }</style >";
  assert.equal(transform(style + first, 0), style + lazyFirst);
  assert.equal(transform(first + style + second, 1), first + style + lazySecond);
  assert.match(readText("templates/modules/nav.html"), /navSettings=\|[^|]*\$\{siteDarkLogo\}[^|]*\|/);

  const rendered = transform(
    '<noscript><img src="/fallback.png" alt="fb"></noscript><p><img src="/hero.png" alt="hero"></p><p><img\n  class="second"\n  src="/second.png"></p>',
    1,
  );
  assert.ok(rendered.includes('<noscript><img src="/fallback.png" alt="fb"></noscript>'), "noscript 内 img 不应被改写");
  assert.ok(rendered.includes('<img src="/hero.png" alt="hero">'), "noscript 后的首张正文图应保持 eager");
  assert.match(rendered, /<img\s+decoding="async"\s+loading="lazy"[\s\S]*src="\/second\.png"/, "后续跨行 img 应注入 loading=lazy 与 decoding=async");

  for (const file of ["templates/shop/modules/recommendations.html", "templates/modules/widgets/shop-card.html"]) {
    const html = readText(file);
    const imgTags = [...html.matchAll(/<img\b[^>]*>/g)].map((match) => match[0]);
    assert.ok(imgTags.length > 0, `${file} 应包含 img 标签`);
    for (const tag of imgTags) {
      assert.ok(tag.includes('loading="lazy"'), `${file} 图片应显式声明 loading="lazy": ${tag}`);
    }
  }

  for (const [file, minCount] of [
    ["templates/modules/moments/content.html", 1],
    ["templates/modules/moments/detail.html", 1],
    ["templates/modules/author/content.html", 1],
    ["templates/modules/widgets/tabs_group.html", 2],
    ["templates/modules/index/header/moments.html", 1],
    ["templates/maintenance.html", 1],
  ]) {
    const html = readText(file);
    const renderCalls = (html.match(/modules\/rich-content :: render\(/g) || []).length;
    const markers = (html.match(/data-sky-lazy-content/g) || []).length;
    assert.ok(renderCalls >= minCount, `${file} 应至少 ${minCount} 处调用 modules/rich-content :: render(...)`);
    assert.ok(markers >= minCount, `${file} 应至少 ${minCount} 处携带 data-sky-lazy-content`);
    assert.equal(html.includes('th:utext="${content.html}"'), false, `${file} 不应保留裸 th:utext="\${content.html}"`);
    assert.equal(html.includes('th:utext="${#strings.defaultString(description'), false, `${file} 维护页描述不应绕过 rich-content`);
  }

  const articleScript = readText("src/static/js/article-content.js");
  assert.match(
    articleScript,
    /export function prepareContentLazyImages[\s\S]*?'#article-content, \.sky-rich-content, \[data-sky-lazy-content\]'/,
    "prepareContentLazyImages 应覆盖 [data-sky-lazy-content]",
  );
  assert.match(
    articleScript,
    /const richContainers = Array\.from\(document\.querySelectorAll\('#article-content, \.sky-rich-content'\)\);/,
    "mountArticleContent 的 richContainers 不应误包含 [data-sky-lazy-content]",
  );

  const momentContent = readText("templates/modules/moments/content.html");
  assert.match(
    momentContent,
    /th:if="\$\{hasCurrentAvatar\}"[\s\S]*?loading="lazy" decoding="async"/,
    "瞬间发布弹窗当前用户头像应显式声明 loading=\"lazy\" decoding=\"async\"",
  );
  const docContent = readText("templates/modules/doc-content.html");
  assert.match(
    docContent,
    /th:if="\$\{contributor\?\.avatar\}"[\s\S]*?loading="lazy" decoding="async"/,
    "文档贡献者头像应显式声明 loading=\"lazy\" decoding=\"async\"",
  );
  const aboutScript = readText("src/pages/about/about.js");
  assert.match(aboutScript, /image\.loading = 'lazy';/, "关于页位置静态地图应显式设置 image.loading = 'lazy'");
});

test("SITE-PBT 24. 插件契约印章、pluginFinder 版本门槛与 plugin-surfaces 台账防漂移", () => {
  const contractsByPlugin = new Map(pluginContracts.map((entry) => [entry.plugin, entry]));
  const findContract = (pluginId) =>
    contractsByPlugin.get(pluginId) ||
    pluginContracts.find((entry) => Array.isArray(entry.aliases) && entry.aliases.includes(pluginId));

  // (a) templates/ 与 src/ 中全部 @halo-contract 印章与 scripts/plugin-contracts.mjs 100% 一致
  const stampFiles = [
    ...htmlTemplates(),
    ...walk("src", (p) => /\.(?:js|ts|mjs|cjs|css|html)$/.test(p) && !p.endsWith(".min.js") && !p.endsWith(".min.css")),
  ];
  let stampCount = 0;
  for (const file of stampFiles) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/@halo-contract\b([^\n*]*)/g)) {
      stampCount += 1;
      const body = match[1];
      const pluginMatch = body.match(/\bplugin=([^\s]+)/);
      const versionMatch = body.match(/\bcontract=([^\s]+)/);
      assert.ok(pluginMatch && versionMatch, `${rel(file)}: malformed @halo-contract stamp: ${match[0].trim()}`);
      const pluginId = pluginMatch[1];
      const stampVersion = versionMatch[1];
      const contract = contractsByPlugin.get(pluginId);
      assert.ok(contract, `${rel(file)}: @halo-contract references unknown plugin "${pluginId}"`);
      assert.equal(
        stampVersion,
        contract.contractVersion,
        `${rel(file)}: @halo-contract version drift for "${pluginId}" (${stampVersion} !== ${contract.contractVersion})`,
      );
    }
  }
  assert.ok(stampCount > 0, "expected at least one @halo-contract stamp in templates/ or src/");

  // (b) templates/ 中所有 pluginFinder.available(id, range) 必须带版本区间且最低版本与契约一致
  let availableCallCount = 0;
  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    for (const match of html.matchAll(/pluginFinder\.available\s*\(([^)]*)\)/g)) {
      availableCallCount += 1;
      const rawArgs = match[1];
      const parsed = rawArgs.match(/^\s*(['"])([^'"]+)\1\s*(?:,\s*(['"])([^'"]+)\3\s*)?$/);
      assert.ok(parsed, `${rel(file)}: unparseable pluginFinder.available(${rawArgs})`);
      const pluginId = parsed[2];
      const range = parsed[4];
      assert.ok(
        range,
        `${rel(file)}: bare pluginFinder.available('${pluginId}') without version range is forbidden`,
      );
      const contract = findContract(pluginId);
      assert.ok(contract, `${rel(file)}: pluginFinder.available references unknown plugin "${pluginId}"`);
      const minMatch = range.match(/^>=\s*([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)(?:\s|$)/);
      assert.ok(minMatch, `${rel(file)}: pluginFinder.available('${pluginId}', '${range}') must specify >=<minVersion>`);
      assert.equal(
        minMatch[1],
        contract.contractVersion,
        `${rel(file)}: pluginFinder.available('${pluginId}', '${range}') min version !== contract ${contract.contractVersion}`,
      );
    }
  }
  assert.ok(availableCallCount > 0, "expected at least one pluginFinder.available(...) call in templates/");

  // (c) docs/plugin-surfaces.json 中 bindings、sources 与 checks 完整性校验
  const surfaces = JSON.parse(readText("docs/plugin-surfaces.json"));
  assert.ok(Array.isArray(surfaces.bindings) && surfaces.bindings.length > 0, "docs/plugin-surfaces.json bindings must be non-empty");
  assert.ok(surfaces.checks && typeof surfaces.checks === "object", "docs/plugin-surfaces.json checks must be an object");

  const definedChecks = new Set(Object.keys(surfaces.checks));
  const referencedChecks = new Set();
  const seenBindingPlugins = new Set();

  for (const binding of surfaces.bindings) {
    assert.ok(
      contractsByPlugin.has(binding.plugin),
      `docs/plugin-surfaces.json: binding "${binding.plugin}" not found in scripts/plugin-contracts.mjs`,
    );
    assert.equal(
      seenBindingPlugins.has(binding.plugin),
      false,
      `docs/plugin-surfaces.json: duplicate binding "${binding.plugin}"`,
    );
    seenBindingPlugins.add(binding.plugin);

    const sources = binding.sources && typeof binding.sources === "object" ? Object.keys(binding.sources) : [];
    assert.ok(sources.length > 0, `docs/plugin-surfaces.json: binding "${binding.plugin}" has no sources`);
    for (const sourcePath of sources) {
      assert.ok(
        existsSync(resolve(ROOT, sourcePath)),
        `docs/plugin-surfaces.json: binding "${binding.plugin}" references missing source file "${sourcePath}"`,
      );
    }

    for (const checkId of binding.checks || []) {
      assert.ok(
        definedChecks.has(checkId),
        `docs/plugin-surfaces.json: binding "${binding.plugin}" references undefined check "${checkId}"`,
      );
      referencedChecks.add(checkId);
    }
  }

  const orphanChecks = [...definedChecks].filter((checkId) => !referencedChecks.has(checkId));
  assert.deepEqual(
    orphanChecks,
    [],
    `docs/plugin-surfaces.json: unreferenced orphan checks found: ${orphanChecks.join(", ")}`,
  );
});
