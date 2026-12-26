// ComfyUI frontend wiring for the "MiniMaxH3PromptInput" node.
//
// What this file does (and only this):
//   1. On nodes of type MiniMaxH3PromptInput, keeps the native multiline
//      "prompt" widget as the value carrier (so workflow JSON stays a plain
//      widgets_values[0] string) but hides its row from the canvas.
//   2. Adds one DOM widget that hosts the H3 editor from ./h3_editor.js.
//   3. Syncs editor text <-> native widget value on every edit, and pushes the
//      loaded workflow value back into the editor after configure.
//   4. Builds the reference-slot snapshot the editor mirrors: it looks at the
//      downstream "MiniMax H3 Reference to Video" node that this node's prompt
//      output feeds, reads which ref_* inputs already have material attached
//      (and where those materials come from), and exposes disconnect / reorder
//      that edit those very connections (no second upload, no local store).
//
// Boundaries: no network of its own, no backend routes, no prompt inspection.
// The editor module itself is UI-only; this file only connects it to the node
// and to the downstream H3 node's existing ref_* wiring.

import { app } from "../../scripts/app.js";
import { createH3Editor } from "./h3_editor.js";

const NODE_TYPE = "MiniMaxH3PromptInput";
const H3_TYPE = "MiniMaxH3ReferenceToVideo";
const EDITOR_WIDGET_NAME = "h3_prompt_editor";
const MIN_WIDTH = 640;
const EDITOR_HEIGHT = 740;

// Native generation-parameter widgets created from __init__.py (hidden on canvas,
// edited through the editor's inline parameter strip). Widget values stay the source
// of truth so workflow JSON serialization is untouched.
const PARAM_WIDGET_NAMES = ['aspect_ratio', 'megapixels', 'multiple', 'duration'];
const PARAM_DEFAULTS = {
  aspect_ratio: '3:4 (Portrait Standard)',
  megapixels: 0.4,
  multiple: 32,
  duration: 8.0
};
const PARAM_RANGES = {
  megapixels: { min: 0.1, max: 16, step: 0.01 },
  multiple: { min: 8, max: 128, step: 4 },
  duration: { min: 0.5, max: 140, step: 0.1 }
};
const ASPECT_FALLBACK = [
  '1:1 (Square)', '2:3 (Portrait Photo)', '3:2 (Photo)', '3:4 (Portrait Standard)',
  '4:3 (Standard)', '9:16 (Portrait Widescreen)', '16:9 (Widescreen)', '21:9 (Ultrawide)'
];

// Fixed slot layout of the downstream reference node (mirrors its Autogrow
// definitions; the live limit is read from the node's comfyDynamic.autogrow
// template when available, these are only the fallback defaults).
const H3_GROUPS = [
  { key: "images", autogrow: "ref_images", prefix: "ref_image_", kind: "picture", limit: 9 },
  { key: "videos", autogrow: "ref_videos", prefix: "ref_video_", kind: "video", limit: 3 },
  { key: "videoAudios", autogrow: "ref_video_audios", prefix: "ref_video_audio_", kind: "audio", limit: 3 },
  { key: "audios", autogrow: "ref_audios", prefix: "ref_audio_", kind: "audio", limit: 3 }
];
const GROUP_BY_KEY = Object.fromEntries(H3_GROUPS.map(g => [g.key, g]));

const MEDIA_EXT = {
  picture: /\.(png|jpe?g|webp|gif|bmp|avif|tiff?)$/i,
  video: /\.(mp4|mov|webm|mkv|avi|m4v|mpg|mpeg|wmv|flv|ts)$/i,
  audio: /\.(wav|mp3|flac|ogg|m4a|aac|opus|wma|aiff?)$/i
};
const KIND_TAG = { picture: "Picture", video: "Video", audio: "Audio" };

function safe(fn, label) {
  try {
    return fn();
  } catch (err) {
    console.error(`[H3PromptInput] ${label}`, err);
  }
}

function findNodeWidget(node, name) {
  const widgets = Array.isArray(node?.widgets) ? node.widgets : [];
  return widgets.find((w) => w && w.name === name && w.type !== 'button') || null;
}

function hideNativeWidget(w) {
  if (!w) return;
  w.hidden = true;
  if (w.options && typeof w.options === 'object') w.options.hidden = true;
}

// Find the nearest scrollable popup/panel under the pointer that can still
// scroll in the wheel's direction. Popovers (glossary / examples / structure /
// media) must consume their own scrolling instead of zooming the canvas.
function findScrollableAncestor(target, host, dy) {
  let cur = target && target.nodeType === 1 ? target : null;
  while (cur && cur !== host) {
    if (dy) {
      const st = getComputedStyle(cur);
      if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 1) {
        const atTop = cur.scrollTop <= 0;
        const atBottom = cur.scrollTop + cur.clientHeight >= cur.scrollHeight - 1;
        if (!((dy < 0 && atTop) || (dy > 0 && atBottom))) return cur;
      }
    }
    cur = cur.parentElement;
  }
  return null;
}

// Forward a wheel event from the DOM widget to the LiteGraph canvas so the node
// area still zooms the graph like the rest of the canvas.
function forwardWheelToCanvas(e) {
  const c = app && app.canvas;
  const target = (c && (c.canvas || c.canvasEl)) || document.querySelector('canvas#graph-canvas');
  if (!target || typeof WheelEvent !== 'function') return;
  try {
    target.dispatchEvent(new WheelEvent('wheel', {
      deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode,
      clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
      ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey,
      bubbles: true, cancelable: true, view: window
    }));
  } catch (err) {
    console.error('[H3PromptInput] forward wheel', err);
  }
}

function readNativeText(node) {
  const widgets = Array.isArray(node?.widgets) ? node.widgets : [];
  const native = widgets.find((w) => w && w.name === "prompt" && w.type !== "button");
  if (native && typeof native.value === "string") return native.value;
  const values = node?.widgets_values;
  if (Array.isArray(values)) {
    const first = values[0];
    if (typeof first === "string") return first;
  }
  return "";
}

function writeNativeText(node, text) {
  const native = node?.__h3pi?.native;
  if (native) {
    if (native.value !== text) native.value = text;
    return;
  }
  if (Array.isArray(node?.widgets_values)) node.widgets_values[0] = text;
  else if (node) node.widgets_values = [text];
}

function syncEditorFromNode(node) {
  const state = node?.__h3pi;
  if (!state || state.tornDown || !state.editor) return;
  const text = readNativeText(node);
  if (state.editor.getText() !== text) safe(() => state.editor.setText(text), "setText from node");
}

/* =====================================================================
 * Graph helpers (read-only unless called through disconnect / reorder)
 * ===================================================================== */
function getLinkById(graph, id) {
  if (!graph || id == null) return null;
  const links = graph.links;
  if (!links) return null;
  if (typeof links.get === "function") return links.get(id) || null;
  return links[id] || null;
}

function isH3RefToVideoNode(n) {
  if (!n) return false;
  const cls = n.comfyClass || n.type || "";
  if (cls === H3_TYPE) return true;
  return !!(n.comfyDynamic && n.comfyDynamic.autogrow && n.comfyDynamic.autogrow.ref_images);
}

function isRerouteNode(n) {
  if (!n) return false;
  return /reroute/i.test(String(n.type || n.comfyClass || ""));
}

// Walk the output links of `node`; Reroute nodes are transparently crossed.
function findDownstreamH3(node) {
  const graph = node && node.graph;
  if (!graph || typeof graph.getNodeById !== "function") return null;
  let fallback = null;
  const queue = [{ node, depth: 0 }];
  const seen = new Set([node.id]);
  while (queue.length) {
    const cur = queue.shift();
    let foundHere = null;
    const outs = Array.isArray(cur.node.outputs) ? cur.node.outputs : [];
    for (let oi = 0; oi < outs.length; oi++) {
      const ids = outs[oi] && Array.isArray(outs[oi].links) ? outs[oi].links : [];
      for (const lid of ids) {
        const link = getLinkById(graph, lid);
        if (!link) continue;
        const t = graph.getNodeById(link.target_id);
        if (!t) continue;
        if (isH3RefToVideoNode(t)) {
          const inp = Array.isArray(t.inputs) ? t.inputs[link.target_slot] : null;
          const promptBound = inp && /^prompt\b/i.test(String(inp.name || ""));
          if (promptBound) { if (!foundHere) foundHere = t; }
          else if (!fallback) fallback = t;
        } else if (cur.depth < 8 && isRerouteNode(t) && !seen.has(t.id)) {
          seen.add(t.id);
          queue.push({ node: t, depth: cur.depth + 1 });
        }
      }
    }
    if (foundHere) return foundHere;
  }
  return fallback;
}

function resolveDirectSource(graph, link) {
  if (!link || typeof graph.getNodeById !== "function") return null;
  const n = graph.getNodeById(link.origin_id);
  return n ? { node: n, slot: link.origin_slot } : null;
}

// Like resolveDirectSource, but follows Reroute nodes for display purposes.
function resolveRealSource(graph, link) {
  const direct = resolveDirectSource(graph, link);
  if (!direct) return null;
  let node = direct.node, slot = direct.slot, curLink = link, guard = 0;
  while (node && isRerouteNode(node) && guard++ < 8) {
    const inp = Array.isArray(node.inputs) ? node.inputs[0] : null;
    const next = inp && inp.link != null ? getLinkById(graph, inp.link) : null;
    if (!next) break;
    const src = resolveDirectSource(graph, next);
    if (!src) break;
    node = src.node; slot = src.slot; curLink = next;
  }
  return { node, slot, link: curLink };
}

/* =====================================================================
 * Downstream reference-slot reading
 * ===================================================================== */
function readGroupSpec(h3, gd) {
  let max = gd.limit;
  let prefix = gd.prefix;
  const dyn = h3 && h3.comfyDynamic && h3.comfyDynamic.autogrow;
  const spec = dyn && dyn[gd.autogrow];
  if (spec) {
    const t = spec.inputSpec && spec.inputSpec.template;
    if (t && Number.isFinite(t.max)) max = t.max;
    else if (Number.isFinite(spec.max)) max = spec.max;
    if (typeof spec.prefix === "string" && spec.prefix) prefix = spec.prefix;
    else if (t && typeof t.prefix === "string" && t.prefix) prefix = t.prefix;
  }
  return { max: Math.max(0, Math.min(32, Math.floor(max))), prefix };
}

function slotInputName(gd, prefix, idx) {
  return gd.autogrow + "." + prefix + idx;
}

function inputIndexOf(h3, name) {
  if (!h3 || !Array.isArray(h3.inputs)) return -1;
  for (let i = 0; i < h3.inputs.length; i++) {
    if (h3.inputs[i] && h3.inputs[i].name === name) return i;
  }
  return -1;
}

function baseName(p) {
  const s = String(p || "").replace(/\\/g, "/");
  const i = s.lastIndexOf("/");
  return i >= 0 ? s.slice(i + 1) : s;
}

function widgetString(node, names) {
  const ws = Array.isArray(node?.widgets) ? node.widgets : [];
  for (const nm of names) {
    const w = ws.find((x) => x && x.name === nm && typeof x.value === "string");
    if (w && w.value) return w.value;
  }
  return null;
}

// Best-effort media file name of a source node (LoadImage / VHS_LoadVideo /
// LoadAudio / custom loaders). Only reads widget values, never decodes media.
function guessMediaFile(node, kind) {
  if (!node) return null;
  const ext = MEDIA_EXT[kind] || MEDIA_EXT.picture;
  const preferred = kind === "picture"
    ? ["image", "image_file", "filename", "file"]
    : kind === "video"
      ? ["video", "videofile", "video_file", "filename", "file", "path"]
      : ["audio", "audio_file", "audiol", "filename", "file", "path"];
  const named = widgetString(node, preferred);
  if (named && ext.test(named.trim())) return named.trim();
  const ws = Array.isArray(node.widgets) ? node.widgets : [];
  for (const w of ws) {
    if (w && typeof w.value === "string" && ext.test(w.value.trim())) return w.value.trim();
  }
  if (Array.isArray(node.widgets_values)) {
    for (const v of node.widgets_values) {
      if (typeof v === "string" && ext.test(v.trim())) return v.trim();
    }
  }
  return named ? named.trim() : null;
}

// /view only previews still images (PIL); never build one for video / audio.
function imageThumbUrl(file) {
  if (!file) return null;
  const s = String(file).trim();
  if (!s) return null;
  if (/^[a-zA-Z]:[\\/]/.test(s) || s.startsWith("\\\\") || s.startsWith("/")) return null;
  const norm = s.replace(/\\/g, "/");
  const i = norm.lastIndexOf("/");
  const sub = i >= 0 ? norm.slice(0, i) : "";
  const name = i >= 0 ? norm.slice(i + 1) : norm;
  if (!MEDIA_EXT.picture.test(name)) return null;
  try {
    const q = new URLSearchParams();
    q.set("filename", name);
    if (sub) q.set("subfolder", sub);
    q.set("type", "input");
    q.set("preview", "webp;70");
    return "/view?" + q.toString();
  } catch (e) {
    return null;
  }
}

function emptySnapshot() {
  return {
    linked: false,
    h3NodeId: null,
    groups: null,
    items: [],
    counts: { picture: 0, video: 0, videoAudio: 0, audio: 0 }
  };
}

function makeSlotItem(graph, gd, groupKey, slotIdx, inputName, inputIdx, link, kind, n, tag, unpaired) {
  const real = resolveRealSource(graph, link);
  const src = real && real.node ? real.node : null;
  const fileName = src ? guessMediaFile(src, kind) : null;
  const base = baseName(fileName || "");
  return {
    group: groupKey,
    slot: slotIdx,
    kind,
    n,
    tag,
    unpaired: !!unpaired,
    inputName,
    inputIdx,
    name: base || (src ? String(src.type || src.comfyClass || "素材") : "素材"),
    fileName: base,
    srcType: src ? String(src.type || src.comfyClass || "") : "",
    thumbUrl: groupKey === "images" ? imageThumbUrl(fileName) : null,
    id: groupKey + ":" + slotIdx + ":" + (fileName || (src ? src.type : "")) + ":" + n + (unpaired ? ":u" : "")
  };
}

function buildSnapshot(node) {
  const h3 = findDownstreamH3(node);
  if (!h3) return emptySnapshot();
  const graph = h3.graph || node.graph;
  const groups = {};
  for (const gd of H3_GROUPS) {
    const spec = readGroupSpec(h3, gd);
    groups[gd.key] = { max: spec.max, slots: new Array(spec.max).fill(null), _prefix: spec.prefix };
  }
  const items = [];

  // Images + videos: ordinal is 1-based among actually connected slots.
  for (const gd of H3_GROUPS) {
    if (gd.key === "videoAudios" || gd.key === "audios") continue;
    const grp = groups[gd.key];
    let ordinal = 0;
    for (let i = 0; i < grp.max; i++) {
      const name = slotInputName(gd, grp._prefix, i);
      const idx = inputIndexOf(h3, name);
      if (idx < 0) continue;
      const inp = h3.inputs[idx];
      if (!inp || inp.link == null) continue;
      const link = getLinkById(graph, inp.link);
      if (!link) continue;
      ordinal += 1;
      const item = makeSlotItem(graph, gd, gd.key, i, name, idx, link, gd.kind, ordinal, "<" + KIND_TAG[gd.kind] + " " + ordinal + ">", false);
      grp.slots[i] = item;
      items.push(item);
    }
  }

  // Audio ordinals in H3 tokenizer order: paired soundtracks of connected
  // videos first (same slot number = same video ordinal), then standalone audio.
  const aGd = GROUP_BY_KEY.videoAudios;
  const vagrp = groups.videoAudios;
  const vgrp = groups.videos;
  let audioOrd = 0;
  for (let i = 0; i < vagrp.max; i++) {
    const name = slotInputName(aGd, vagrp._prefix, i);
    const idx = inputIndexOf(h3, name);
    if (idx < 0) continue;
    const inp = h3.inputs[idx];
    if (!inp || inp.link == null) continue;
    const link = getLinkById(graph, inp.link);
    if (!link) continue;
    const videoPresent = i < vgrp.max && vgrp.slots[i] != null;
    if (videoPresent) {
      audioOrd += 1;
      const item = makeSlotItem(graph, aGd, "videoAudios", i, name, idx, link, "audio", audioOrd, "<Audio " + audioOrd + ">", false);
      vagrp.slots[i] = item;
      items.push(item);
    } else {
      // H3 only reads ref_video_audio_N when ref_video_N exists; keep it
      // visible (so it can be removed) but mark it as unused / unpaired.
      const item = makeSlotItem(graph, aGd, "videoAudios", i, name, idx, link, "audio", 0, "", true);
      vagrp.slots[i] = item;
      items.push(item);
    }
  }
  const sGd = GROUP_BY_KEY.audios;
  const agrp = groups.audios;
  for (let i = 0; i < agrp.max; i++) {
    const name = slotInputName(sGd, agrp._prefix, i);
    const idx = inputIndexOf(h3, name);
    if (idx < 0) continue;
    const inp = h3.inputs[idx];
    if (!inp || inp.link == null) continue;
    const link = getLinkById(graph, inp.link);
    if (!link) continue;
    audioOrd += 1;
    const item = makeSlotItem(graph, sGd, "audios", i, name, idx, link, "audio", audioOrd, "<Audio " + audioOrd + ">", false);
    agrp.slots[i] = item;
    items.push(item);
  }

  for (const gd of H3_GROUPS) delete groups[gd.key]._prefix;

  const count = (key) => groups[key].slots.reduce((n, s) => n + (s ? 1 : 0), 0);
  return {
    linked: true,
    h3NodeId: h3.id,
    h3Title: String(h3.title || H3_TYPE),
    groups,
    items,
    counts: {
      picture: count("images"),
      video: count("videos"),
      videoAudio: count("videoAudios"),
      audio: count("audios")
    }
  };
}

function snapshotSignature(snap) {
  if (!snap || !snap.linked || !snap.groups) return "unlinked";
  return JSON.stringify([
    snap.h3NodeId,
    H3_GROUPS.map(gd => {
      const g = snap.groups[gd.key];
      return g ? [gd.key, g.max, g.slots.map(s => (s ? [s.id, s.tag, s.unpaired, s.inputName, s.name, s.thumbUrl] : null))] : null;
    }),
    snap.items.map(m => [m.id, m.tag, m.n, m.kind, m.unpaired])
  ]);
}

/* =====================================================================
 * Media controller (the editor's `media` option)
 * ===================================================================== */
function createMediaController(node) {
  let stopped = false;
  let snapshot = emptySnapshot();
  let lastSig = "unlinked";
  let pollTimer = 0;
  let debounceTimer = 0;
  const timers = new Set();
  const subs = new Set();
  const hooked = new WeakSet();
  let hookedH3 = null;
  let hookedNode = false;

  function notify() {
    for (const fn of Array.from(subs)) {
      try { fn(snapshot); } catch (e) { console.error("[H3PromptInput] media subscriber failed", e); }
    }
  }

  function refreshNow(force) {
    if (stopped) return snapshot;
    if (!node.graph || typeof node.graph.getNodeById !== "function") return snapshot;
    const next = safe(() => buildSnapshot(node), "build snapshot") || emptySnapshot();
    const sig = snapshotSignature(next);
    if (!force && sig === lastSig) { hookCurrent(next); return snapshot; }
    lastSig = sig;
    snapshot = next;
    hookCurrent(next);
    notify();
    return snapshot;
  }

  // Watch the H3 node's connection changes (wrapping is per instance, once).
  function hookNode(n) {
    if (!n || hooked.has(n)) return;
    hooked.add(n);
    safe(() => {
      const prev = n.onConnectionsChange;
      n.onConnectionsChange = function (...args) {
        const r = typeof prev === "function" ? prev.apply(this, args) : undefined;
        try { scheduleRefresh(40); } catch (e) {}
        return r;
      };
    }, "hook onConnectionsChange");
  }

  function hookCurrent(snap) {
    if (snap && snap.linked && snap.h3NodeId != null) {
      const g = node.graph;
      const h3 = g && typeof g.getNodeById === "function" ? g.getNodeById(snap.h3NodeId) : null;
      if (h3) { hookedH3 = h3; hookNode(h3); }
    }
  }

  function scheduleRefresh(delay) {
    if (stopped) return;
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = 0;
      if (!stopped) refreshNow(false);
    }, delay == null ? 60 : delay);
  }

  // Called after an edit: the frontend's Autogrow reconciler compacts /
  // re-grows inputs on the next rAF, so sample once before and twice after.
  function settleRefresh() {
    if (stopped) return;
    const run = () => { if (!stopped) refreshNow(false); };
    for (const ms of [40, 180, 360]) {
      const t = setTimeout(() => { timers.delete(t); run(); }, ms);
      timers.add(t);
    }
  }

  // Safety net for changes that do not fire onConnectionsChange: media file
  // picked in a LoadImage widget, autogrow input reconciliation, links added by
  // other extensions, or a downstream node created after us. refreshNow()
  // short-circuits on an unchanged signature, so this does not re-render DOM.
  function startPolling() {
    if (pollTimer || stopped) return;
    pollTimer = setInterval(() => {
      if (stopped || document.visibilityState === "hidden") return;
      refreshNow(false);
    }, 500);
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (pollTimer) clearInterval(pollTimer);
    if (debounceTimer) clearTimeout(debounceTimer);
    for (const t of timers) clearTimeout(t);
    timers.clear();
    pollTimer = 0; debounceTimer = 0;
    subs.clear();
    snapshot = emptySnapshot();
    lastSig = "unlinked";
  }

  if (!hookedNode) {
    hookedNode = true;
    hookNode(node);
  }
  startPolling();

  return {
    _node: node,
    _isStopped() { return stopped; },
    subscribe(fn) {
      if (typeof fn !== "function") return () => {};
      subs.add(fn);
      return () => subs.delete(fn);
    },
    getSnapshot() {
      if (!stopped) refreshNow(false);
      return snapshot;
    },
    refreshNow,
    // Called by the editor's "✕ 连点两次" on a mirror tile.
    disconnect(groupKey, slot) {
      const gd = GROUP_BY_KEY[groupKey];
      if (!gd) return { ok: false, reason: "未知的素材分组：" + String(groupKey) };
      const slotIdx = Number(slot);
      if (!Number.isInteger(slotIdx) || slotIdx < 0) return { ok: false, reason: "无效的槽位编号" };
      if (stopped) return { ok: false, reason: "素材同步器已停止" };
      const h3 = findDownstreamH3(node);
      if (!h3) return { ok: false, reason: "未检测到下游「MiniMax H3 参考转视频」节点" };
      const spec = readGroupSpec(h3, gd);
      const wanted = slotInputName(gd, spec.prefix, slotIdx);
      const idx = inputIndexOf(h3, wanted);
      const inp = idx >= 0 ? h3.inputs[idx] : null;
      if (!inp || inp.link == null) {
        return { ok: false, reason: "槽位 " + (slotIdx + 1) + " 目前没有连线（节点状态可能刚变化）" };
      }
      let ok = false;
      try { ok = h3.disconnectInput(idx) !== false; } catch (e) { return { ok: false, reason: String((e && e.message) || e) }; }
      if (!ok) return { ok: false, reason: "断开失败（节点拒绝了该输入的断开）" };
      settleRefresh();
      return { ok: true };
    },
    // order = old slot numbers in their new sequence (permutation of filled slots).
    reorder(groupKey, order) {
      const gd = GROUP_BY_KEY[groupKey];
      if (!gd) return { ok: false, reason: "未知的素材分组：" + String(groupKey) };
      if (stopped) return { ok: false, reason: "素材同步器已停止" };
      const h3 = findDownstreamH3(node);
      if (!h3) return { ok: false, reason: "未检测到下游「MiniMax H3 参考转视频」节点" };
      const graph = h3.graph || node.graph;
      if (!graph || typeof graph.getNodeById !== "function") return { ok: false, reason: "图不可用" };
      const spec = readGroupSpec(h3, gd);
      const present = [];
      for (let i = 0; i < spec.max; i++) {
        const name = slotInputName(gd, spec.prefix, i);
        const idx = inputIndexOf(h3, name);
        if (idx < 0) continue;
        const inp = h3.inputs[idx];
        if (!inp || inp.link == null) continue;
        const link = getLinkById(graph, inp.link);
        if (!link) continue;
        const direct = resolveDirectSource(graph, link);
        if (!direct || !direct.node) continue;
        present.push({ slot: i, name, idx, direct });
      }
      if (present.length < 2) return { ok: false, reason: "该分组少于 2 个已接入素材，不需要调整顺序" };
      const bySlot = new Map(present.map(p => [p.slot, p]));
      const wanted = [];
      const seen = new Set();
      for (const raw of Array.isArray(order) ? order : []) {
        const s = Number(raw);
        const p = bySlot.get(s);
        if (p && !seen.has(s)) { seen.add(s); wanted.push(p); }
      }
      if (wanted.length !== present.length) return { ok: false, reason: "素材列表刚刚发生变化，请重试" };
      if (wanted.every((p, i) => p === present[i])) return { ok: true, noop: true };

      // Disconnect all current group links (highest slot first), then reconnect
      // the sources in the requested order into the lowest slots 0..n-1.
      for (let i = present.length - 1; i >= 0; i--) {
        try { h3.disconnectInput(present[i].idx); } catch (e) { /* keep going */ }
      }
      const errors = [];
      let connected = 0;
      for (let k = 0; k < wanted.length; k++) {
        const item = wanted[k];
        const targetName = slotInputName(gd, spec.prefix, k);
        const targetIdx = inputIndexOf(h3, targetName);
        if (targetIdx < 0) { errors.push("缺少目标槽位 " + targetName); break; }
        let link = null;
        try { link = item.direct.node.connect(item.direct.slot, h3, targetIdx); } catch (e) { errors.push(String((e && e.message) || e)); link = null; }
        if (!link) { errors.push("无法把 " + item.name + " 连到槽位 " + (k + 1)); break; }
        connected += 1;
      }
      if (errors.length) {
        // Best-effort restore of the original order.
        try {
          for (let k = connected - 1; k >= 0; k--) {
            const ti = inputIndexOf(h3, slotInputName(gd, spec.prefix, k));
            if (ti >= 0) h3.disconnectInput(ti);
          }
          for (let k = 0; k < present.length; k++) {
            const ti = inputIndexOf(h3, slotInputName(gd, spec.prefix, k));
            if (ti >= 0) present[k].direct.node.connect(present[k].direct.slot, h3, ti);
          }
        } catch (e) { /* ignore rollback failure, report original error */ }
        settleRefresh();
        return { ok: false, reason: "调整顺序失败（已尽量还原）：" + errors.join("；") };
      }
      settleRefresh();
      return { ok: true };
    },
    stop,
    scheduleRefresh
  };
}

/* =====================================================================
 * Generation-parameter controller (native widgets <-> inline parameter strip)
 * ===================================================================== */
function createParamsController(node, getEditor) {
  const wrapped = new WeakSet();

  function widget(name) {
    return findNodeWidget(node, name);
  }

  function notify() {
    const ed = getEditor && getEditor();
    if (ed && typeof ed.syncParams === 'function') safe(() => ed.syncParams(), 'sync params into editor');
  }

  function get() {
    const out = {};
    for (const name of PARAM_WIDGET_NAMES) {
      const w = widget(name);
      let v = w && w.value !== undefined && w.value !== null ? w.value : PARAM_DEFAULTS[name];
      if (name === 'multiple') {
        v = Math.round(Number(v));
        if (!Number.isFinite(v)) v = PARAM_DEFAULTS[name];
      } else if (name === 'megapixels' || name === 'duration') {
        v = Number(v);
        if (!Number.isFinite(v)) v = PARAM_DEFAULTS[name];
      } else if (typeof v !== 'string') {
        v = String(v);
      }
      out[name] = v;
    }
    return out;
  }

  function set(name, value) {
    const w = widget(name);
    if (!w) return false;
    if (w.value === value) { notify(); return true; }
    w.value = value;
    try {
      if (typeof w.callback === 'function') w.callback(value, app.canvas, node);
    } catch (err) {
      console.error('[H3PromptInput] native widget callback', err);
    }
    safe(() => node.setDirtyCanvas?.(true, true), 'dirty canvas after param set');
    safe(() => node.graph?.setDirtyCanvas?.(true, true), 'dirty graph after param set');
    notify();
    return true;
  }

  function spec() {
    const valuesOf = (name, fallback) => {
      const w = widget(name);
      const vals = w && w.options && w.options.values;
      if (Array.isArray(vals) && vals.length) return vals.slice();
      return fallback;
    };
    const ranges = {};
    for (const name of Object.keys(PARAM_RANGES)) {
      const w = widget(name);
      const o = (w && w.options) || {};
      const fb = PARAM_RANGES[name];
      ranges[name] = {
        min: Number.isFinite(Number(o.min)) ? Number(o.min) : fb.min,
        max: Number.isFinite(Number(o.max)) ? Number(o.max) : fb.max,
        step: Number.isFinite(Number(o.step)) ? Number(o.step) : fb.step
      };
    }
    return {
      aspectRatios: valuesOf('aspect_ratio', ASPECT_FALLBACK),
      ranges
    };
  }

  // Hook every native param widget's callback so external value changes
  // (workflow load, frontend's post-queue randomize, other extensions) reach the panel.
  function wrapCallbacks() {
    for (const name of PARAM_WIDGET_NAMES) {
      const w = widget(name);
      if (!w || wrapped.has(w)) continue;
      wrapped.add(w);
      const orig = w.callback;
      w.callback = function (...args) {
        let r;
        try {
          r = typeof orig === 'function' ? orig.apply(this, args) : undefined;
        } finally {
          notify();
        }
        return r;
      };
    }
  }

  function refresh() {
    for (const name of PARAM_WIDGET_NAMES) {
      const w = widget(name);
      if (w) hideNativeWidget(w);
    }
    wrapCallbacks();
    notify();
  }

  return { get, set, spec, refresh, notify, wrapCallbacks };
}

/* =====================================================================
 * Node setup
 * ===================================================================== */
function setupNode(node) {
  if (!node || node.__h3pi) return;
  if (typeof node.addDOMWidget !== "function") {
    console.warn("[H3PromptInput] addDOMWidget unavailable in this frontend; editor skipped.");
    return;
  }

  const state = {
    editor: null,
    widget: null,
    native: null,
    media: null,
    tornDown: false
  };
  node.__h3pi = state;

  // 1. Native prompt widget: keep for value + serialization, hide its row.
  const native = (node.widgets || []).find((w) => w && w.name === "prompt" && w.type !== "button") || null;
  state.native = native;
  if (native) {
    safe(() => {
      native.hidden = true;
      if (typeof native.options === "object" && native.options) native.options.hidden = true;
    }, "hide native prompt widget");
    if (typeof native.value !== "string") {
      safe(() => { native.value = readNativeText(node); }, "normalize native value");
    }
  } else {
    console.warn("[H3PromptInput] native prompt widget not found; falling back to widgets_values sync.");
  }

  // 1b. Hide the remaining native parameter widgets (edited via the editor overlay).
  const paramWidgets = {};
  for (const name of PARAM_WIDGET_NAMES) {
    const w = findNodeWidget(node, name);
    if (w) { hideNativeWidget(w); paramWidgets[name] = w; }
  }
  state.paramWidgets = paramWidgets;

  // 2. DOM widget host. Height is flexible: min = EDITOR_HEIGHT, no max.
  const host = document.createElement("div");
  host.className = "h3pi-host";
  host.style.cssText = "width:100%;height:100%;min-height:0;display:block;overflow:hidden;";
  host.style.setProperty("--comfy-widget-min-height", `${EDITOR_HEIGHT}px`);
  host.style.setProperty("--comfy-widget-height", `${EDITOR_HEIGHT}px`);

  // Wheel over the node widens to the graph: the textarea and internal popovers
  // scroll their own content while they can; at their edges (or anywhere else)
  // the wheel zooms the canvas.
  host.addEventListener("wheel", (e) => {
    if (state.tornDown) return;
    e.preventDefault();
    e.stopPropagation();
    const scroller = findScrollableAncestor(e.target, host, e.deltaY);
    if (scroller) {
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? scroller.clientHeight : 1;
      scroller.scrollTop += e.deltaY * unit;
      return;
    }
    forwardWheelToCanvas(e);
  }, { passive: false });

  const initialText = readNativeText(node);

  // 3. Reference-slot controller + generation-parameter controller + editor.
  const media = createMediaController(node);
  state.media = media;
  const params = createParamsController(node, () => state.editor);
  state.params = params;
  let editor = null;
  try {
    editor = createH3Editor(host, {
      initialText,
      media,
      params,
      onTextChange(text) {
        if (state.tornDown) return;
        safe(() => writeNativeText(node, text), "write text to native widget");
      }
    });
  } catch (err) {
    console.error("[H3PromptInput] editor init failed", err);
    safe(() => media.stop(), "stop media controller");
    return;
  }
  state.editor = editor;
  safe(() => params.wrapCallbacks(), "wrap native param widget callbacks");
  safe(() => editor.syncParams(), "initial params sync");

  // 4. Register DOM widget (non-serialized; native prompt widget owns the value).
  let widget = null;
  try {
    widget = node.addDOMWidget(EDITOR_WIDGET_NAME, "h3prompt", host, {
      serialize: false,
      hideOnZoom: true,
      getMaxHeight: () => 100000
    });
  } catch (err) {
    console.error("[H3PromptInput] addDOMWidget failed", err);
  }
  state.widget = widget || null;
  if (widget) {
    safe(() => {
      widget.serialize = false;
      if (widget.options) {
        widget.options.serialize = false;
        widget.options.minNodeSize = [MIN_WIDTH, EDITOR_HEIGHT];
        widget.options.hideOnZoom = true;
      }
      const prevRemove = widget.onRemove;
      widget.onRemove = function (...args) {
        teardown();
        return typeof prevRemove === "function" ? prevRemove.apply(this, args) : undefined;
      };
    }, "configure DOM widget");
  }

  // 5. Node hooks: teardown + re-configure sync + refresh on our own link changes.
  safe(() => {
    const prevRemoved = node.onRemoved;
    node.onRemoved = function (...args) {
      teardown();
      return typeof prevRemoved === "function" ? prevRemoved.apply(this, args) : undefined;
    };
    const prevConfigure = node.onConfigure;
    node.onConfigure = function (...args) {
      const result = typeof prevConfigure === "function" ? prevConfigure.apply(this, args) : undefined;
      syncEditorFromNode(node);
      safe(() => params.refresh(), "refresh params after configure");
      queueMicrotask(() => { syncEditorFromNode(node); safe(() => params.refresh(), "refresh params after configure (microtask)"); safe(() => media.refreshNow(false), "refresh media after configure"); });
      return result;
    };
    const prevConn = node.onConnectionsChange;
    node.onConnectionsChange = function (...args) {
      const result = typeof prevConn === "function" ? prevConn.apply(this, args) : undefined;
      safe(() => media.scheduleRefresh(50), "refresh media on connection change");
      return result;
    };
  }, "node hooks");

  function teardown() {
    if (state.tornDown) return;
    state.tornDown = true;
    safe(() => media.stop(), "stop media controller");
    try {
      editor.destroy();
    } catch (err) {
      console.error("[H3PromptInput] editor.destroy failed", err);
    }
    state.editor = null;
  }

  // 5b. Keep a usable minimum width even when other extensions call
  //     node.setSize(node.computeSize()) (e.g. a text-bookmark button added to
  //     this node). DOM widgets report minWidth 0, which would otherwise
  //     collapse the node to its title width.
  safe(() => {
    const prevComputeSize = node.computeSize;
    node.computeSize = function (...args) {
      const result = typeof prevComputeSize === "function" ? prevComputeSize.apply(this, args) : [this.size?.[0] || MIN_WIDTH, this.size?.[1] || EDITOR_HEIGHT];
      if (Array.isArray(result)) {
        result[0] = Math.max(Number(result[0]) || 0, MIN_WIDTH);
        result[1] = Math.max(Number(result[1]) || 0, EDITOR_HEIGHT);
      }
      return result;
    };
  }, "computeSize guard");

  // 6. Initial size (never shrink a saved, larger node).
  safe(() => {
    const cur = Array.isArray(node.size) ? node.size : [MIN_WIDTH, EDITOR_HEIGHT];
    const w = Math.max(Number(cur[0]) || 0, MIN_WIDTH);
    const h = Math.max(Number(cur[1]) || 0, EDITOR_HEIGHT);
    if (typeof node.setSize === "function") node.setSize([w, h]);
    if (typeof node.setDirtyCanvas === "function") node.setDirtyCanvas(true, true);
    node.graph?.setDirtyCanvas?.(true, true);
  }, "initial size");

  // 7. First snapshot right away (graph links are already restored at nodeCreated
  //    in most flows; afterConfigureGraph will refresh again once loaded).
  safe(() => media.refreshNow(true), "initial media refresh");
}

app.registerExtension({
  name: "ComfyUI.H3PromptInput",
  async nodeCreated(node) {
    if (!node) return;
    const cls = node.comfyClass || node.type || node.constructor?.comfyClass;
    if (cls !== NODE_TYPE) return;
    setupNode(node);
  },
  async afterConfigureGraph() {
    try {
      const nodes = app.graph?._nodes || app.graph?.nodes || [];
      for (const node of nodes) {
        if (!node || !node.__h3pi) continue;
        syncEditorFromNode(node);
        safe(() => node.__h3pi.params?.refresh?.(), "refresh params after graph configure");
        safe(() => node.__h3pi.media?.refreshNow?.(false), "refresh media after graph configure");
      }
    } catch (err) {
      console.error("[H3PromptInput] afterConfigureGraph sync failed", err);
    }
  }
});
