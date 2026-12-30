/**
 * API Workbench DevTools — pure logic.
 * UMD-style: works in the browser (window.ApiWorkbenchLogic)
 * and in Node (require('./logic.js')) for tests. No dependencies.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ApiWorkbenchLogic = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function typeOf(value) {
    if (value === null) return 'null';
    if (Array.isArray(value)) return 'array';
    return typeof value; // object | string | number | boolean | undefined
  }

  /* ---------------- Parsing with friendly error position ---------------- */

  function positionToLineColumn(text, position) {
    var upto = String(text).slice(0, Math.max(0, position));
    var lines = upto.split('\n');
    return { line: lines.length, column: lines[lines.length - 1].length + 1 };
  }

  /**
   * Fallback error locator: some engines report a JSON error with no
   * position at all. This small recursive-descent scanner walks the text
   * following the JSON grammar and returns the index where it first
   * cannot continue (or text.length for truncated input).
   */
  function locateJsonError(text) {
    var i = 0;
    var n = text.length;
    function skipWs() { while (i < n && ' \t\n\r'.indexOf(text[i]) !== -1) i += 1; }
    function parseString() {
      // text[i] === '"'
      i += 1;
      while (i < n) {
        var ch = text[i];
        if (ch === '"') { i += 1; return true; }
        if (ch === '\\') {
          var esc = text[i + 1];
          if ('"\\/bfnrt'.indexOf(esc) !== -1) { i += 2; continue; }
          if (esc === 'u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) { i += 6; continue; }
          return false;
        }
        if (ch < ' ') return false; // raw control character in string
        i += 1;
      }
      return false;
    }
    function parseValue() {
      skipWs();
      if (i >= n) return false;
      var ch = text[i];
      if (ch === '{') {
        i += 1; skipWs();
        if (text[i] === '}') { i += 1; return true; }
        for (;;) {
          skipWs();
          if (text[i] !== '"' || !parseString()) return false;
          skipWs();
          if (text[i] !== ':') return false;
          i += 1;
          if (!parseValue()) return false;
          skipWs();
          if (text[i] === ',') { i += 1; continue; }
          if (text[i] === '}') { i += 1; return true; }
          return false;
        }
      }
      if (ch === '[') {
        i += 1; skipWs();
        if (text[i] === ']') { i += 1; return true; }
        for (;;) {
          if (!parseValue()) return false;
          skipWs();
          if (text[i] === ',') { i += 1; continue; }
          if (text[i] === ']') { i += 1; return true; }
          return false;
        }
      }
      if (ch === '"') return parseString();
      var rest = text.slice(i);
      var literal = /^(true|false|null)/.exec(rest);
      if (literal) { i += literal[0].length; return true; }
      var number = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(rest);
      if (number) { i += number[0].length; return true; }
      return false;
    }
    if (!parseValue()) return Math.min(i, n);
    skipWs();
    return i < n ? i : n; // trailing garbage, or end of truncated input
  }

  /**
   * Parse JSON text.
   * @returns {{ok:true,value:*}|{ok:false,error:string,position:(number|null),line:(number|null),column:(number|null),context:string}}
   */
  function parseJson(text) {
    if (typeof text !== 'string' || text.trim() === '') {
      return {
        ok: false,
        error: 'Input is empty — paste a JSON document first.',
        position: 0, line: 1, column: 1, context: ''
      };
    }
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch (err) {
      var message = err && err.message ? err.message : String(err);
      var match = /position\s+(\d+)/i.exec(message);
      var position = match ? parseInt(match[1], 10) : null;
      // Some engines report "line X column Y" instead of a position.
      var line = null, column = null;
      var lc = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message);
      if (lc) { line = parseInt(lc[1], 10); column = parseInt(lc[2], 10); }
      if (position === null && line === null) {
        // Newer engines sometimes omit the position entirely; locate it.
        position = locateJsonError(text);
      }
      if (position !== null && line === null) {
        var pos = positionToLineColumn(text, position);
        line = pos.line; column = pos.column;
      }
      var context = '';
      if (position !== null) {
        var start = Math.max(0, position - 24);
        var end = Math.min(text.length, position + 24);
        context = (start > 0 ? '…' : '') + text.slice(start, end).replace(/\n/g, '↵') +
          (end < text.length ? '…' : '');
      }
      var friendly = message
        .replace(/\s+in JSON at position \d+.*$/i, '')
        .replace(/\s+at position \d+.*$/i, '')
        .replace(/,?\s*\.\.\.[\s\S]*is not valid JSON$/i, '')
        .replace(/,?\s*"[\s\S]*"\s+is not valid JSON$/i, '');
      return {
        ok: false, error: friendly, position: position,
        line: line, column: column, context: context
      };
    }
  }

  /* ---------------- Format / minify / sort ---------------- */

  function formatJson(value, indent) {
    var size = indent === undefined ? 2 : indent;
    return JSON.stringify(value, null, size);
  }

  function minifyJson(value) {
    return JSON.stringify(value);
  }

  function sortKeysDeep(value) {
    if (Array.isArray(value)) return value.map(sortKeysDeep);
    if (isPlainObject(value)) {
      var out = {};
      Object.keys(value).sort().forEach(function (key) {
        out[key] = sortKeysDeep(value[key]);
      });
      return out;
    }
    return value;
  }

  /* ---------------- JSONPath-style query ----------------
   * Supported:  $            root
   *             $.a.b        child keys
   *             $.a[0]       array index (negative counts from end)
   *             $.a[*].id    wildcard over array items / object values
   *             $.a.*.id     wildcard, dot form
   *             $..key       recursive descent: every "key" at any depth
   *             $['a-b']     quoted key (single or double quotes)
   *             $.a[1,3]     union of indexes
   * Returns [{ path, value }, ...] in document order. Unknown paths -> [].
   * Throws Error with a readable message for a malformed query string.
   */
  function tokenizeQuery(query) {
    if (typeof query !== 'string' || query.trim() === '') {
      throw new Error('Query is empty — try $.data[0].id');
    }
    var s = query.trim();
    if (s[0] !== '$') throw new Error('Query must start with $ (the root), e.g. $.users[*].id');
    var tokens = [];
    var i = 1;
    while (i < s.length) {
      if (s[i] === '.') {
        if (s[i + 1] === '.') { // recursive descent
          i += 2;
          if (s[i] === '*') { tokens.push({ type: 'recursiveWildcard' }); i += 1; continue; }
          var rname = readName(s, i);
          if (!rname) throw new Error('Expected a key after ".." at index ' + i);
          tokens.push({ type: 'recursive', key: rname.name });
          i = rname.next;
          continue;
        }
        i += 1;
        if (s[i] === '*') { tokens.push({ type: 'wildcard' }); i += 1; continue; }
        var name = readName(s, i);
        if (!name) throw new Error('Expected a key after "." at index ' + i);
        tokens.push({ type: 'key', key: name.name });
        i = name.next;
        continue;
      }
      if (s[i] === '[') {
        var close = findBracketClose(s, i);
        if (close === -1) throw new Error('Unclosed "[" at index ' + i);
        var inner = s.slice(i + 1, close).trim();
        if (inner === '*') {
          tokens.push({ type: 'wildcard' });
        } else if (/^-?\d+(\s*,\s*-?\d+)*$/.test(inner)) {
          tokens.push({
            type: 'indexes',
            indexes: inner.split(',').map(function (p) { return parseInt(p.trim(), 10); })
          });
        } else if (/^('([^']*)'|"([^"]*)")$/.test(inner)) {
          tokens.push({ type: 'key', key: inner.slice(1, -1) });
        } else {
          throw new Error('Unsupported bracket segment [' + inner + '] — use [0], [*] or [\'key\']');
        }
        i = close + 1;
        continue;
      }
      throw new Error('Unexpected character "' + s[i] + '" at index ' + i);
    }
    return tokens;
  }

  function readName(s, i) {
    var m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(s.slice(i));
    if (!m) return null;
    return { name: m[0], next: i + m[0].length };
  }

  function findBracketClose(s, i) {
    var quote = null;
    for (var j = i + 1; j < s.length; j++) {
      var ch = s[j];
      if (quote) { if (ch === quote) quote = null; }
      else if (ch === "'" || ch === '"') quote = ch;
      else if (ch === ']') return j;
    }
    return -1;
  }

  function childPath(base, key) {
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
      ? base + '.' + key
      : base + '[' + JSON.stringify(key) + ']';
  }

  function collectRecursive(node, path, key, out) {
    if (Array.isArray(node)) {
      node.forEach(function (item, idx) { collectRecursive(item, path + '[' + idx + ']', key, out); });
    } else if (isPlainObject(node)) {
      Object.keys(node).forEach(function (k) {
        var p = childPath(path, k);
        if (k === key) out.push({ path: p, value: node[k] });
        collectRecursive(node[k], p, key, out);
      });
    }
  }

  function collectAllDescendants(node, path, out) {
    if (Array.isArray(node)) {
      node.forEach(function (item, idx) {
        var p = path + '[' + idx + ']';
        out.push({ path: p, value: item });
        collectAllDescendants(item, p, out);
      });
    } else if (isPlainObject(node)) {
      Object.keys(node).forEach(function (k) {
        var p = childPath(path, k);
        out.push({ path: p, value: node[k] });
        collectAllDescendants(node[k], p, out);
      });
    }
  }

  function queryPath(data, query) {
    var tokens = tokenizeQuery(query);
    var current = [{ path: '$', value: data }];
    tokens.forEach(function (token) {
      var next = [];
      current.forEach(function (node) {
        var value = node.value;
        if (token.type === 'key') {
          if (isPlainObject(value) && Object.prototype.hasOwnProperty.call(value, token.key)) {
            next.push({ path: childPath(node.path, token.key), value: value[token.key] });
          }
        } else if (token.type === 'indexes') {
          if (Array.isArray(value)) {
            token.indexes.forEach(function (idx) {
              var real = idx < 0 ? value.length + idx : idx;
              if (real >= 0 && real < value.length) {
                next.push({ path: node.path + '[' + real + ']', value: value[real] });
              }
            });
          }
        } else if (token.type === 'wildcard') {
          if (Array.isArray(value)) {
            value.forEach(function (item, idx) { next.push({ path: node.path + '[' + idx + ']', value: item }); });
          } else if (isPlainObject(value)) {
            Object.keys(value).forEach(function (k) { next.push({ path: childPath(node.path, k), value: value[k] }); });
          }
        } else if (token.type === 'recursive') {
          collectRecursive(value, node.path, token.key, next);
        } else if (token.type === 'recursiveWildcard') {
          collectAllDescendants(value, node.path, next);
        }
      });
      current = next;
    });
    return current;
  }

  /* ---------------- Search keys / values ----------------
   * Case-insensitive substring search over object keys and primitive
   * values. Returns [{ path, key, value, matchType: 'key'|'value' }].
   */
  function searchPaths(data, query) {
    if (typeof query !== 'string' || query.trim() === '') return [];
    var needle = query.trim().toLowerCase();
    var results = [];
    (function walk(node, path, key) {
      if (key !== null && key.toLowerCase().indexOf(needle) !== -1) {
        results.push({ path: path, key: key, value: node, matchType: 'key' });
      }
      if (Array.isArray(node)) {
        node.forEach(function (item, idx) { walk(item, path + '[' + idx + ']', null); });
      } else if (isPlainObject(node)) {
        Object.keys(node).forEach(function (k) { walk(node[k], childPath(path, k), k); });
      } else if (node !== null && node !== undefined) {
        if (String(node).toLowerCase().indexOf(needle) !== -1) {
          results.push({ path: path, key: key, value: node, matchType: 'value' });
        }
      }
    })(data, '$', null);
    return results;
  }

  /* ---------------- Diff two documents ----------------
   * Returns [{ path, type:'added'|'removed'|'changed', oldValue?, newValue? }]
   * Objects are compared key by key, arrays index by index.
   */
  function deepEqual(a, b) {
    if (a === b) return true;
    if (typeOf(a) !== typeOf(b)) return false;
    if (Array.isArray(a)) {
      return a.length === b.length && a.every(function (item, i) { return deepEqual(item, b[i]); });
    }
    if (isPlainObject(a)) {
      var ka = Object.keys(a), kb = Object.keys(b);
      return ka.length === kb.length && ka.every(function (k) {
        return Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]);
      });
    }
    return false;
  }

  function diffJson(before, after) {
    var changes = [];
    (function walk(a, b, path) {
      if (deepEqual(a, b)) return;
      if (isPlainObject(a) && isPlainObject(b)) {
        Object.keys(a).forEach(function (k) {
          var p = childPath(path, k);
          if (!Object.prototype.hasOwnProperty.call(b, k)) {
            changes.push({ path: p, type: 'removed', oldValue: a[k] });
          } else {
            walk(a[k], b[k], p);
          }
        });
        Object.keys(b).forEach(function (k) {
          if (!Object.prototype.hasOwnProperty.call(a, k)) {
            changes.push({ path: childPath(path, k), type: 'added', newValue: b[k] });
          }
        });
        return;
      }
      if (Array.isArray(a) && Array.isArray(b)) {
        var max = Math.max(a.length, b.length);
        for (var i = 0; i < max; i++) {
          var p = path + '[' + i + ']';
          if (i >= a.length) changes.push({ path: p, type: 'added', newValue: b[i] });
          else if (i >= b.length) changes.push({ path: p, type: 'removed', oldValue: a[i] });
          else walk(a[i], b[i], p);
        }
        return;
      }
      changes.push({ path: path, type: 'changed', oldValue: a, newValue: b });
    })(before, after, '$');
    return changes;
  }

  /* ---------------- Statistics ---------------- */

  function jsonStats(data) {
    var stats = {
      depth: 0,
      keyCount: 0,
      nodeCount: 0,
      typeCounts: { object: 0, array: 0, string: 0, number: 0, boolean: 0, null: 0 },
      arrayLengths: [],
      maxArrayLength: 0,
      totalArrayItems: 0,
      stringBytes: 0
    };
    (function walk(node, path, depth) {
      stats.nodeCount += 1;
      var t = typeOf(node);
      if (Object.prototype.hasOwnProperty.call(stats.typeCounts, t)) stats.typeCounts[t] += 1;
      if (t === 'string') stats.stringBytes += node.length;
      if (Array.isArray(node) || isPlainObject(node)) {
        stats.depth = Math.max(stats.depth, depth);
      }
      if (Array.isArray(node)) {
        stats.arrayLengths.push({ path: path, length: node.length });
        stats.maxArrayLength = Math.max(stats.maxArrayLength, node.length);
        stats.totalArrayItems += node.length;
        node.forEach(function (item, idx) { walk(item, path + '[' + idx + ']', depth + 1); });
      } else if (isPlainObject(node)) {
        var keys = Object.keys(node);
        stats.keyCount += keys.length;
        keys.forEach(function (k) { walk(node[k], childPath(path, k), depth + 1); });
      }
    })(data, '$', 1);
    // A bare primitive has depth 0; containers count from 1.
    if (!Array.isArray(data) && !isPlainObject(data)) stats.depth = 0;
    stats.arrayLengths.sort(function (a, b) { return b.length - a.length; });
    return stats;
  }

  /* ---------------- TypeScript interface generation ---------------- */

  function toPascalCase(name) {
    var cleaned = String(name).replace(/[^A-Za-z0-9]+(.)/g, function (_, ch) { return ch.toUpperCase(); })
      .replace(/[^A-Za-z0-9]/g, '');
    if (!cleaned) cleaned = 'Value';
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    if (/^\d/.test(cleaned)) cleaned = 'N' + cleaned;
    return cleaned;
  }

  function singular(name) {
    if (/ies$/.test(name)) return name.slice(0, -3) + 'y';
    if (/ses$/.test(name)) return name.slice(0, -2);
    if (/s$/.test(name) && !/ss$/.test(name)) return name.slice(0, -1);
    return name;
  }

  /**
   * Generate TypeScript interfaces from a JSON value.
   * Nested objects become named interfaces; arrays of objects merge their
   * keys (keys missing from some items become optional `?`); mixed types
   * become unions. A non-object root becomes a `type` alias.
   */
  function generateTypeScript(data, rootName) {
    var root = toPascalCase(rootName || 'Root');
    var interfaces = [];      // [{name, lines:[..]}] in discovery order
    var seenNames = {};

    function uniqueName(base) {
      if (!seenNames[base]) { seenNames[base] = 1; return base; }
      seenNames[base] += 1;
      return base + seenNames[base];
    }

    function typeFor(value, hint) {
      var t = typeOf(value);
      if (t === 'string') return 'string';
      if (t === 'number') return 'number';
      if (t === 'boolean') return 'boolean';
      if (t === 'null') return 'null';
      if (t === 'array') return arrayType(value, hint);
      if (t === 'object') return objectType([value], hint);
      return 'unknown';
    }

    function arrayType(arr, hint) {
      if (arr.length === 0) return 'unknown[]';
      var objects = arr.filter(isPlainObject);
      var others = arr.filter(function (v) { return !isPlainObject(v); });
      var parts = [];
      if (objects.length) parts.push(objectType(objects, singular(hint)));
      others.forEach(function (v) {
        var p = typeFor(v, hint);
        if (parts.indexOf(p) === -1) parts.push(p);
      });
      var inner = parts.join(' | ');
      return (parts.length > 1 ? '(' + inner + ')' : inner) + '[]';
    }

    // objects: one or more sample objects whose shapes are merged.
    function objectType(objects, hint) {
      var name = uniqueName(toPascalCase(hint));
      var placeholder = { name: name, lines: [] };
      interfaces.push(placeholder); // reserve position before recursing
      var allKeys = [];
      objects.forEach(function (obj) {
        Object.keys(obj).forEach(function (k) { if (allKeys.indexOf(k) === -1) allKeys.push(k); });
      });
      placeholder.lines = allKeys.map(function (key) {
        var presentIn = objects.filter(function (o) {
          return Object.prototype.hasOwnProperty.call(o, key);
        });
        var optional = presentIn.length < objects.length;
        var values = presentIn.map(function (o) { return o[key]; });
        var fieldType;
        if (values.every(isPlainObject)) {
          fieldType = objectType(values, key);
        } else if (values.every(Array.isArray)) {
          var merged = values.reduce(function (acc, a) { return acc.concat(a); }, []);
          fieldType = arrayType(merged, key);
        } else {
          var parts = [];
          values.forEach(function (v) {
            var p = typeFor(v, key);
            if (parts.indexOf(p) === -1) parts.push(p);
          });
          fieldType = parts.join(' | ');
        }
        var fieldName = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
        return '  ' + fieldName + (optional ? '?' : '') + ': ' + fieldType + ';';
      });
      return name;
    }

    var rootType;
    if (isPlainObject(data)) {
      rootType = objectType([data], root);
    } else if (Array.isArray(data)) {
      rootType = arrayType(data, root);
      if (interfaces.length === 0) {
        return 'export type ' + root + ' = ' + rootType + ';\n';
      }
      var alias = 'export type ' + root + ' = ' + rootType + ';\n';
      return renderInterfaces() + '\n' + alias;
    } else {
      return 'export type ' + root + ' = ' + typeFor(data, root) + ';\n';
    }
    void rootType;
    return renderInterfaces();

    function renderInterfaces() {
      return interfaces.map(function (iface) {
        return 'export interface ' + iface.name + ' {\n' +
          (iface.lines.length ? iface.lines.join('\n') + '\n' : '') + '}';
      }).join('\n\n') + '\n';
    }
  }

  return {
    isPlainObject: isPlainObject,
    typeOf: typeOf,
    parseJson: parseJson,
    locateJsonError: locateJsonError,
    positionToLineColumn: positionToLineColumn,
    formatJson: formatJson,
    minifyJson: minifyJson,
    sortKeysDeep: sortKeysDeep,
    queryPath: queryPath,
    tokenizeQuery: tokenizeQuery,
    searchPaths: searchPaths,
    diffJson: diffJson,
    deepEqual: deepEqual,
    jsonStats: jsonStats,
    generateTypeScript: generateTypeScript,
    toPascalCase: toPascalCase
  };
});
