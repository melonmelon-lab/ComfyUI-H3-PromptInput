// MiniMax H3 prompt editor core — a self-contained, embeddable DOM widget.
//
// This module is UI-only and fully local:
//   - Autocomplete candidates come from a static MiniMax H3 vocabulary plus the
//     reference slots that the connected "MiniMax H3 Reference to Video" node
//     already has wired (no network, no model calls, no prompt inspection).
//   - Prompt text is edited verbatim; the structure checklist only checks
//     literal section headings / tag references, it never rewrites content.
//   - The reference strip is a mirror of the downstream H3 node's ref_* inputs
//     (supplied by the host page through the `media` controller). Nothing is
//     stored locally: deleting / reordering edits that node's connections.
//
// Public API:
//   import { createH3Editor } from "./h3_editor.js";
//   const session = createH3Editor(hostElement, {
//     onTextChange(text) {...},
//     media: { subscribe(fn), getSnapshot(), disconnect(group, slot), reorder(group, order) }
//   });

/* =====================================================================
 * 0. Icons (inline SVG paths)
 * ===================================================================== */
const ICON_PATHS = {
  layers: '<path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="M3 12l9 5 9-5"/><path d="M3 16l9 5 9-5"/>',
  braces: '<path d="M8 3H7a2 2 0 0 0-2 2v4a2 2 0 0 1-2 2 2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h1"/><path d="M16 3h1a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2 2 2 0 0 0-2 2v4a2 2 0 0 1-2 2h-1"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
  section: '<path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/>',
  tag: '<path d="M3 11V4h7l11 11-7 7L3 11Z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-8 9"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  dialog: '<path d="M4 5h16v11H11l-5 4v-4H4V5Z"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  shot: '<path d="M4 8h16v11H4z"/><path d="M4 8l2-4h12l2 4"/><path d="M8 4l-1 4M12 4l-1 4M16 4l-1 4"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
  shield: '<path d="M12 3 5 6v6c0 4 3 6.5 7 9 4-2.5 7-5 7-9V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  upload: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 20h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4 4 10-10"/>',
  alert: '<path d="M12 4 3 20h18L12 4Z"/><path d="M12 10v4M12 17v.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.5"/>',
  circle: '<circle cx="12" cy="12" r="7.5"/>',
  wave: '<path d="M4 11v2M8 7v10M12 4v16M16 8v8M20 10v4"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="M19 16v4M17 18h4"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'
};

function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON_PATHS[name] || ICON_PATHS.circle) + '</svg>';
}

/* =====================================================================
 * 1. Static MiniMax H3 vocabulary (Ref2VA six-section / base three-field / fixed enums)
 * ===================================================================== */
const SECTIONS = [
  { id: 'subject_definitions', group: 'ref', hint: '素材定义：每个参考主体 / 场景 / 视频 / 音频一行' },
  { id: 'summary', group: 'ref', hint: '任务摘要：以 [任务类型] 开头，概括成片目标' },
  { id: 'retention_analysis', group: 'ref', hint: '保留关系：每条素材一行，标注保留强度' },
  { id: 'detailed_description', group: 'ref', hint: '分镜正文：风格句 + [Shot N] 按播放顺序描写' },
  { id: 'overall_soundscape', group: 'both', hint: '环境声与物理音效（不含对白与配乐）' },
  { id: 'non_diegetic_music', group: 'both', hint: '观众专属配乐；不需要配乐时写 N/A' },
  { id: 'integrated_multimodal_description', group: 'base', hint: '基础模式主时间轴（T2VA / I2VA / FL2VA）' }
];
const SECTION_MAP = Object.fromEntries(SECTIONS.map(s => [s.id, s]));
const SECTION_GROUP_LABEL = {
  ref: 'Ref2VA 六段式 · 顺序固定',
  both: '六段式 / 基础模式共用',
  base: '基础模式三字段'
};
const GROUP_ORDER = { ref: 0, both: 1, base: 2 };

const TASKS = [
  { value: 'reference generation', hint: '素材提供角色 / 场景 / 动作等生成指引' },
  { value: 'keyframe completion', hint: '图片作为首帧 / 尾帧 / 关键帧锚点' },
  { value: 'video editing', hint: '直接修改一条已有的源视频' },
  { value: 'video continuation', hint: '从已有源视频续写 / 延续 / 转场' },
  { value: 'audio reuse', hint: '原样复用同一条音频信号（全部或部分）' },
  { value: 'audio reference', hint: '只参考音色 / 风格 / 节奏，不复制音频信号' }
];

const VISUAL_RETENTION = [
  { value: 'fully_preserved', hint: '完整保留：身份、服装、场景布局等稳定' },
  { value: 'partially_preserved', hint: '部分保留：指定特征保留，其余允许修改' },
  { value: 'attribute_transfer', hint: '属性迁移：动作 / 表情 / 服装等转移到另一主体' },
  { value: 'weak_reference', hint: '弱参考：只借氛围、色彩、构图或节奏' }
];
const AUDIO_RETENTION = [
  { value: 'fully_copy', hint: '整条源音频成为成片完整的最终音轨' },
  { value: 'partially_copy', hint: '只复制部分时间线或部分音频层' },
  { value: 'reference', hint: '只参考音色 / 节奏 / 风格 / 内容，不复制信号' },
  { value: 'weak_reference', hint: '弱参考：只保留类别或氛围上的相似' }
];

const TASK_ZH = {
  'reference generation': '参考生成',
  'keyframe completion': '关键帧补全',
  'video editing': '视频编辑',
  'video continuation': '视频续写',
  'audio reuse': '音频复用',
  'audio reference': '音频参考'
};

// Official camera vocabulary (T2VA / Ref2VA prompt guide: motion type + amplitude + speed).
// `en` is the official table term, `ins` the natural sentence form after "The camera ",
// `zhIns` the Chinese sentence form after 镜头 / 摄像机, `zh` the Chinese gloss.
const CAMERA_MOVES = [
  { en: 'Zoom In', ins: 'zooms in', zhIns: '变焦推近', zh: '变焦推近', desc: '机位不动，焦距变长、视野拉近' },
  { en: 'Zoom Out', ins: 'zooms out', zhIns: '变焦拉远', zh: '变焦拉远', desc: '机位不动，焦距变短、视野拉远' },
  { en: 'Push In', ins: 'pushes in', zhIns: '推近', zh: '推镜', desc: '机位向前推进' },
  { en: 'Pull Out', ins: 'pulls out', zhIns: '拉远', zh: '拉镜', desc: '机位向后拉远' },
  { en: 'Pan Left', ins: 'pans left', zhIns: '向左摇', zh: '向左摇镜', desc: '机位不动，镜头水平向左转' },
  { en: 'Pan Right', ins: 'pans right', zhIns: '向右摇', zh: '向右摇镜', desc: '机位不动，镜头水平向右转' },
  { en: 'Truck Left', ins: 'trucks left', zhIns: '向左横移', zh: '向左横移', desc: '整机水平向左平移' },
  { en: 'Truck Right', ins: 'trucks right', zhIns: '向右横移', zh: '向右横移', desc: '整机水平向右平移' },
  { en: 'Tilt Up', ins: 'tilts up', zhIns: '向上仰摇', zh: '向上仰摇', desc: '机位不动，镜头垂直向上仰' },
  { en: 'Tilt Down', ins: 'tilts down', zhIns: '向下俯摇', zh: '向下俯摇', desc: '机位不动，镜头垂直向下俯' },
  { en: 'Pedestal Up', ins: 'pedestals up', zhIns: '上升', zh: '升镜', desc: '整机向上移动' },
  { en: 'Pedestal Down', ins: 'pedestals down', zhIns: '下降', zh: '降镜', desc: '整机向下移动' },
  { en: 'Arc Shot', ins: 'moves in an arc around the subject', zhIns: '环绕主体', zh: '环绕镜头', desc: '围绕主体做弧形运动' },
  { en: 'Tracking Shot', ins: 'tracks the moving subject', zhIns: '跟随主体', zh: '跟拍镜头', desc: '跟随移动中的主体' },
  { en: 'Static Shot', ins: 'holds a static shot', zhIns: '保持固定', zh: '固定镜头', desc: '机位与焦距都保持不动' },
  { en: 'Shake Slightly', ins: 'shakes slightly', zhIns: '轻微晃动', zh: '轻微抖动', desc: '镜头轻微晃动' },
  { en: 'Shake Strongly', ins: 'shakes strongly', zhIns: '强烈晃动', zh: '强烈抖动', desc: '镜头剧烈晃动' },
  { en: 'POV', ins: '', zhIns: '主观视角', zh: '主观视角（POV）', desc: '角色第一人称视角；常直接写 POV / POV shot' },
  { en: 'Roll Clockwise', ins: 'rolls clockwise', zhIns: '顺时针旋转', zh: '顺时针旋转', desc: '绕镜头光轴顺时针旋转' },
  { en: 'Roll Counterclockwise', ins: 'rolls counterclockwise', zhIns: '逆时针旋转', zh: '逆时针旋转', desc: '绕镜头光轴逆时针旋转' }
];
const CAMERA_MODS = [
  { en: 'with small amplitude', zh: '小幅度', desc: '小范围构图变化' },
  { en: 'with large amplitude', zh: '大幅度', desc: '大范围构图变化' },
  { en: 'at slow speed', zh: '慢速', desc: '运动节奏慢' },
  { en: 'at fast speed', zh: '快速', desc: '运动节奏快' }
];
const DIALOG_LANGS = [
  ['English', '英语 / 英文'], ['Chinese', '中文'], ['Japanese', '日语'], ['Korean', '韩语'],
  ['Cantonese', '粤语'], ['French', '法语'], ['German', '德语'], ['Spanish', '西班牙语']
];

const SIX_ORDER = ['subject_definitions', 'summary', 'retention_analysis', 'detailed_description', 'overall_soundscape', 'non_diegetic_music'];
const BASE_ORDER = ['integrated_multimodal_description', 'overall_soundscape', 'non_diegetic_music'];
const ALL_SECTION_IDS = new Set([...SIX_ORDER, 'integrated_multimodal_description']);

const KIND_LABEL = { picture: '图片', video: '视频', audio: '音频' };
const KIND_PLURAL = { picture: '参考图片', video: '参考视频', audio: '参考音频' };
const KIND_TAG = { picture: 'Picture', video: 'Video', audio: 'Audio' };
const KIND_ICON = { picture: 'image', video: 'film', audio: 'music' };
const KIND_ORDER = ['picture', 'video', 'audio'];
const GROUP_DEFS = [
  { key: 'images', label: '图片', kind: 'picture', slotKind: 'picture', icon: 'image', title: '参考图片' },
  { key: 'videos', label: '视频', kind: 'video', slotKind: 'video', icon: 'film', title: '参考视频' },
  { key: 'videoAudios', label: '音轨', kind: 'audio', slotKind: 'audioTrack', icon: 'wave', title: '视频音轨（与同号视频配对）' },
  { key: 'audios', label: '音频', kind: 'audio', slotKind: 'audio', icon: 'music', title: '独立参考音频' }
];
const GROUP_BY_KEY = Object.fromEntries(GROUP_DEFS.map(g => [g.key, g]));
const UNLINKED_HINT = '未检测到下游的 MiniMax H3 参考转视频 节点。把本节点的 prompt 输出连到它的 prompt 输入后，它 ref_* 输入上已接入的图片 / 视频 / 音轨 / 音频会自动同步到这里，不用再上传一次。';

// Fixed-vocabulary lookups & glossary (shared by the caret tip and the 术语 panel).
const RETENTION_LOOKUP = {};
for (const d of VISUAL_RETENTION) RETENTION_LOOKUP[d.value] = Object.assign(RETENTION_LOOKUP[d.value] || {}, { visual: d.hint });
for (const d of AUDIO_RETENTION) RETENTION_LOOKUP[d.value] = Object.assign(RETENTION_LOOKUP[d.value] || {}, { audio: d.hint });
const TASK_LOOKUP = Object.fromEntries(TASKS.map(t => [t.value, t.hint]));
const RET_VALUES_VIS = VISUAL_RETENTION.map(d => d.value);
const RET_VALUES_AUD = AUDIO_RETENTION.map(d => d.value);

const GLOSSARY = [
  {
    id: 'ret-visual',
    title: '保留标记 · 视觉',
    note: 'retention_analysis 里 Subject / Picture / Video 行用。写法：<Subject 1>: fully_preserved - 说明，或 <Subject 1>（fully_preserved）：说明（标签后输入 : 或 （ 会自动弹出候选）。',
    items: VISUAL_RETENTION.map(d => ({ term: d.value, desc: d.hint, insert: d.value }))
  },
  {
    id: 'ret-audio',
    title: '保留标记 · 音频',
    note: 'retention_analysis 里 <Audio n> 行用。和视觉不是同一套，别混用；<Audio 1> 后输入 : 或 （ 会弹出这四个。',
    items: AUDIO_RETENTION.map(d => ({ term: d.value, desc: d.hint, insert: d.value }))
  },
  {
    id: 'tasks',
    title: '任务类型',
    note: '写在 summary 开头的方括号里，可用 + 组合多个，如 [reference generation + video continuation]。输入 [ 会自动补全。',
    items: TASKS.map(t => ({ term: '[' + t.value + ']', desc: t.hint + '（中文：' + TASK_ZH[t.value] + '）', insert: '[' + t.value + '] ' }))
  },
  {
    id: 'camera',
    title: '运镜词表 · 中英参照表',
    note: '官方规则：完整运镜 = 运动类型 + 幅度 + 速度。幅度和速度只在有意义时加；中幅度与常速通常省略。点任意行把该句式插入光标处；在正文写「The camera」或「镜头」后也会自动弹出预测。',
    table: true,
    items: CAMERA_MOVES.map(m => ({ term: m.en, ins: m.ins, zh: m.zh, desc: m.desc, insert: m.ins ? m.ins + ' ' : '' }))
      .concat(CAMERA_MODS.map(m => ({ term: m.en, ins: m.en, zh: m.zh, desc: m.desc, insert: m.en + ' ' })))
  },
  {
    id: 'tags',
    title: '固定标签与符号',
    note: '输入 < 补全标签 / 对白 / 主体；输入 @ 引用已定义主体或下游已接入素材；输入 (S 和 [ 补全说话人与镜头。点词条可插入到光标处。',
    items: [
      { term: '<Subject n>', dyn: 'Subject', desc: '可复用主体：先在 subject_definitions 里写一行 <Subject 1> 描述来定义，正文再用 <Subject 1> 指代' },
      { term: '<Picture n>', dyn: 'Picture', desc: '参考图片：编号对应下游「参考转视频」节点的第 n 个图片槽位（ref_image_0 起）' },
      { term: '<Video n>', dyn: 'Video', desc: '参考视频：编号对应下游「参考转视频」节点的第 n 个视频槽位（ref_video_0 起）' },
      { term: '<Audio n>', dyn: 'Audio', desc: '参考音频：先按与视频配对的音轨编号，再排独立音频' },
      { term: '<d>…</d>', insert: '<d>[Chinese] </d> ', desc: '对白 / 歌词：<d> 内先写语言标签（[Chinese] / [English]），再写逐字台词；说话人、语气写在 <d> 外面' },
      { term: '(S1)', dyn: 'Speaker', desc: '说话人编号：按首次开口顺序分配，同一人全片复用；多人同时发声写 (S1,S2)' },
      { term: '[Shot n]', dyn: 'Shot', desc: '镜头标记：放在 detailed_description 每个镜头开头，按播放顺序递增' },
      { term: 'At 00:00.000', insert: 'At 00:00.000', desc: '切镜时间戳：接在 [Shot N] 后面，格式为 分:秒.毫秒' },
      { term: '<scenetrans>', insert: '<scenetrans>', desc: '一句台词跨越切镜时在切口两侧标记，并写明 continues seamlessly across the cut / carries over from the previous shot 等' },
      { term: '<cutoff>', insert: '<cutoff>', desc: '台词被片尾截断时标记，并说明音频在片尾被截断' },
      { term: '"…"', insert: '"', desc: '画面里真实可见的文字（招牌 / 标签 / 字幕 / 霓虹灯）用英文双引号包住，原文逐字保留、不翻译，如 A red neon sign reading "营业中"' },
      { term: 'N/A', insert: 'N/A', desc: '不需要配乐（non_diegetic_music）或全片静音（overall_soundscape）时明确写 N/A，不要留空' },
      { term: 'No dialogue', insert: 'No dialogue, no speech, no voiceover; lips stay closed. ', desc: '无对白：写进 integrated_multimodal_description / detailed_description 正文，明确不说话、不唱歌、不旁白、嘴唇闭合；overall_soundscape 只写环境音，全片静音才写 N/A' }
    ]
  },
  {
    id: 'sections',
    title: '段落标题',
    note: '六段式顺序固定：subject_definitions → summary → retention_analysis → detailed_description → overall_soundscape → non_diegetic_music。行首输入段名前缀（如 sub）可补全。',
    items: SECTIONS.map(s => ({ term: s.id + ':', desc: s.hint, insert: s.id + ':\n' }))
  },
  {
    id: 'instructions',
    title: '对齐指令 · 基础三字段开头',
    note: 'T2VA 不写指令；I2VA（首帧）/ FL2VA（首尾帧）/ L2VA（尾帧）在整篇最前面写官方固定句，空一行再接三字段。在正文前输入 For / How 会自动预测（结尾秒数取当前时长参数）。',
    items: [
      { term: 'I2VA', desc: '首帧图：For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.', insert: 'For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.\n\n' },
      { term: 'FL2VA', desc: '首帧 + 尾帧：Picture 1 对齐 0.00 秒，Picture 2 对齐结尾秒数（[Shot N] 与 S.SS 按实际改）', insert: 'How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from [Shot 1]) aligns with the 8.00-second mark of the target video.\n\n' },
      { term: 'L2VA', desc: '仅尾帧：<Picture 1> 对齐结尾秒数（[Shot N] 与 S.SS 按实际改）', insert: 'How the reference pictures align with the target video — <Picture 1> (from [Shot 1]) aligns with the 8.00-second mark of the target video.\n\n' }
    ]
  },
  {
    id: 'styles',
    title: '风格词 · 基础三字段',
    note: '官方指南常用风格词：基础模式写在 [Shot 1] 后面；六段式在 detailed_description 开头另起风格句（The target video is in … style.）。输入风格词前缀会自动预测。',
    items: [
      { term: 'Live-action, cinematic', desc: '真人实拍 · 电影感（官方指南最常见开头）', insert: 'Live-action, cinematic, ' },
      { term: '2D-animated', desc: '二维动画 / 手绘风格', insert: '2D-animated, ' },
      { term: '3D CG', desc: '三维计算机图形风格', insert: '3D CG, ' },
      { term: 'claymation', desc: '黏土动画 / 定格质感', insert: 'claymation, ' },
      { term: 'watercolor', desc: '水彩手绘风格', insert: 'watercolor, ' },
      { term: 'vintage film', desc: '复古胶片质感、颗粒与褪色', insert: 'vintage film, ' }
    ]
  }
];

const SKELETON_SIX = 'subject_definitions:\n\nsummary:\n\nretention_analysis:\n\ndetailed_description:\n\noverall_soundscape:\n\nnon_diegetic_music:\n';
const SKELETON_BASE = 'integrated_multimodal_description:\n\noverall_soundscape:\n\nnon_diegetic_music:\n';

const SKELETON_META = {
  six: {
    label: '六段骨架',
    block: SKELETON_SIX,
    headers: ['subject_definitions:', 'summary:', 'retention_analysis:', 'detailed_description:', 'overall_soundscape:', 'non_diegetic_music:']
  },
  base: {
    label: '三字段骨架',
    block: SKELETON_BASE,
    headers: ['integrated_multimodal_description:', 'overall_soundscape:', 'non_diegetic_music:']
  }
};

// Official H3 prompt examples (from the official prompt guide and ComfyUI H3
// templates) offered as fill-in templates. Text is stored verbatim.
const EXAMPLES = [
  {
    id: "samurai", icon: "image", kind: "six",
    title: "首帧图生视频（六段式）", tag: "keyframe completion + reference generation",
    desc: "官方 max_r2v 模板：<Picture 1> 作为首帧，单镜头动作扩展 + 环境声 / 配乐",
    text: "subject_definitions:\n<Subject 1> is the otherworldly samurai in <Picture 1>, featuring light blue skin with yellow markings, a tall blue curved hat, and a black face mask with gold studs. He wears a thick brown fur collar over a teal kimono-style top with orange and red patches, dark blue armor panels on his waist, and red and purple sashes. Two katana swords with dark scabbards and gold hilts are tucked into his waist, and he carries a massive backpack bound with thick brown ropes, loaded with blue and green bedrolls, a wooden container, and yellow gourds.\n<Subject 2> is the alien night environment and intricate, colorful 2D comic illustration style in <Picture 1>, characterized by a starry purple and blue sky, a massive dark circular celestial sphere, wispy cyan smoke, and stylized light blue leafy foliage in the foreground.\n<Picture 1> is the first frame of [Shot 1], showing <Subject 1> standing in profile within <Subject 2>.\n\nsummary:\n[keyframe completion + reference generation] The target video begins with <Picture 1> as the first frame, showing <Subject 1> standing in the alien night landscape of <Subject 2>. The tranquil scene is interrupted when a monster attacks, prompting <Subject 1> to draw his sword and perform a powerful, dynamic slash to fight the creature, bringing the still illustration into intense animated combat.\n\nretention_analysis:\n<Picture 1> ([Shot 1] first frame): fully_preserved - the target video starts exactly from this image, preserving the initial composition, the side-profile view of <Subject 1>, and the background elements of <Subject 2>.\n<Subject 1> (appears in [Shot 1]): fully_preserved - the samurai's light blue skin, studded mask, tall hat, fur collar, patched teal clothing, massive loaded backpack, and katana swords remain intact and clearly visible during his rapid combat movements.\n<Subject 2> (appears in [Shot 1]): fully_preserved - the deep purple and blue starry sky, the dark celestial sphere, the curling cyan smoke, the light blue foliage, and the intricate flat-shaded 2D illustration style are maintained throughout the action.\n\ndetailed_description:\nThe target video is in an intricate, colorful, flat-shaded 2D comic illustration style.\n\n[Shot 1] The shot begins with <Picture 1> as the first frame. In the center of the frame, <Subject 1> stands in profile, facing left within the alien night environment of <Subject 2>. The otherworldly samurai is fully realized, featuring light blue skin speckled with yellow markings, a tall, curved blue hat, and a black face mask dotted with gold studs covering his lower face. He wears a heavy, textured brown fur collar over a teal, kimono-style top adorned with bright orange and red patches. Dark blue armor panels hang at his waist, secured by red and purple sashes, where two katana swords with dark scabbards and gold hilts are tucked. On his back, he carries a massive, towering backpack bound tightly with thick brown ropes, loaded with green and blue bedrolls, a wooden bucket, and round yellow gourds. The background of <Subject 2> features a deep purple and blue night sky filled with four-pointed stars, dominated by the massive silhouette of a dark circular celestial sphere. Wispy, stylized cyan smoke curls upward behind him, while light blue, leafy plants fill the foreground.\n\nSuddenly, the tranquil atmosphere is broken as a menacing, shadowy monster with glowing red eyes and jagged claws bursts into the frame from the left edge, lunging toward the samurai. Reacting with lightning speed, <Subject 1> pivots his upper body, his purple-gloved right hand snapping down to grip the gold hilt of his primary katana. With a fluid, explosive motion, he draws the blade from its dark scabbard, the polished steel catching the starlight. The sudden movement causes his heavy, rope-bound backpack to shift heavily, the gourds and bedrolls swaying with realistic secondary motion, while his brown fur collar rustles wildly. The camera dynamically pushes in and arcs slightly to capture the action, heightening the intensity of the confrontation.\n\n<Subject 1> steps forward, planting his foot firmly among the light blue foliage, and unleashes a devastating, sweeping slash toward the lunging monster. The blade cuts through the air with a stylized, trailing arc of light blue energy, striking the beast's claws. The monster recoils from the heavy impact, its dark form twisting backward. The samurai follows through with his swing, his posture low and grounded, the intricate details of his patched teal clothing and studded dark armor fully visible in the dramatic combat stance. The curling cyan smoke of <Subject 2> swirls violently around them, disturbed by the shockwave of the sword strike, as the shot ends on this tense, action-packed battle tableau.\n\noverall_soundscape:\nA tense, atmospheric soundscape featuring the crisp, metallic ring of a sword being quickly drawn from its scabbard, followed by the heavy whoosh of a blade slicing through the air and a deep, resonant impact as the weapon connects with the monster's claws, all set against a backdrop of eerie, howling nocturnal wind.\n\nnon_diegetic_music:\nA fast-paced, dramatic orchestral track with driving taiko drums, sharp shamisen plucks, and tense strings, matching the sudden burst of combat action.\n"
  },
  {
    id: "fashion", icon: "image", kind: "six",
    title: "多关键帧分镜（六段式）", tag: "keyframe completion + reference generation",
    desc: "官方 multiframe 模板：4 张关键帧对应 4 个镜头，[Shot n] At 00:0x.000 按时间切镜",
    text: "subject_definitions:\n<Subject 1> is the woman in <Picture 1>, featuring pale skin, bright red lipstick, wearing a white textured swim cap covered in raised bumps and a blue sleeveless collared shirt with white polka dots.\n<Picture 1> is the first frame of [Shot 1], showing <Subject 1> holding a green apple with a leaf over her right eye against a solid blue background.\n<Picture 2> is the keyframe of [Shot 2], showing the woman wearing a smooth teal green swim cap and a red swimsuit top, resting her chin on a red ball stacked on a soccer ball, while holding a red tennis racket that casts a grid shadow across her face.\n<Picture 3> is the keyframe of [Shot 3], showing the woman in a black geometric textured swim cap and a sleek black swimsuit leaning over a vivid blue table towards a yellow apple with a matchstick stuck in it on a red plate, with a mirror reflecting the arrangement against an ocean background.\n<Picture 4> is the first frame of [Shot 4], showing a blurry, ethereal white humanoid head and neck in profile against a soft blue-gray gradient background.\n\nsummary:\n[keyframe completion + reference generation] The target video is a dynamic fashion photography collection featuring <Subject 1> in various surreal, highly stylized vignettes. It begins with <Picture 1> as <Subject 1> dynamically poses with a green apple against a solid blue background. The video then progresses through rapid stylistic cuts: first matching <Picture 2> where she balances her chin on stacked balls while a racket casts a shifting grid shadow on her face, and then matching <Picture 3> where she leans over a table towards a yellow apple with a matchstick, set against a rippling ocean backdrop. The video concludes by cutting to the abstract, blurry white humanoid profile from <Picture 4>, which slightly vibrates before freezing to end the sequence.\n\nretention_analysis:\n<Subject 1> (appears in [Shot 1], [Shot 2], [Shot 3]): partially_preserved - <Subject 1>'s facial identity, pale skin, and distinct red lipstick are maintained across the first three shots, but her swim cap and clothing are explicitly changed in [Shot 2] and [Shot 3] to match the distinct fashion styles of those keyframes.\n<Picture 1> ([Shot 1] first frame): fully_preserved - the video starts exactly from <Picture 1>'s framing, subject state, and solid blue background.\n<Picture 2> ([Shot 2] keyframe): fully_preserved - the specific surreal arrangement of the red ball, soccer ball, tennis racket, and the resulting grid shadow on the face is accurately recreated in [Shot 2].\n<Picture 3> ([Shot 3] keyframe): fully_preserved - the precise composition of the black-clad model, the yellow apple with a matchstick on a red plate, the mirror reflection, and the outdoor ocean background is accurately established in [Shot 3].\n<Picture 4> ([Shot 4] first frame): fully_preserved - the blurry, abstract white humanoid profile is directly used as the static ending composition of [Shot 4].\n\ndetailed_description:\nThe target video is a dynamic fashion photography film collection presented in a highly stylized, cinematic live-action medium. The visuals are characterized by bold, contrasting primary colors, crisp lighting, and surreal, editorial compositions.\n\n[Shot 1] The shot begins from <Picture 1>. <Subject 1> is positioned centrally against a vibrant, solid blue background. She wears a striking white textured swim cap covered in small raised bumps, complementing her blue sleeveless collared shirt adorned with white polka dots. Her pale skin and bright red lipstick stand out vividly. She holds a bright green apple with a single, crisp green leaf directly over her right eye, gripping it lightly with her slender fingers. To fulfill the dynamic fashion intent, the camera pushes in sharply. As the framing tightens, <Subject 1> slowly lowers the green apple away from her face, revealing her intense, unblinking gaze. The crisp studio lighting highlights the textures of her cap and the smooth surface of the apple, establishing a high-fashion, editorial atmosphere.\n\n[Shot 2] At 00:01.500, the shot cuts to the next fashion vignette, whose keyframe corresponds to <Picture 2>. <Subject 1> is now seen in profile against a two-toned background of solid blue above and a vibrant red surface below. She wears a smooth teal green swim cap and a red swimsuit top. Her pose is sculptural: she rests her chin gracefully atop a small red ball, which is precariously stacked on a classic black-and-white soccer ball. In her hand, she holds a bright red tennis racket vertically near her face. The strong directional sunlight casts a distinct, sharp grid shadow from the racket's strings across her closed eyes and pale skin. The camera executes a smooth, continuous arc shot around her. This movement causes the harsh grid shadow to dynamically glide and warp across her facial contours, while she subtly tilts her head, maintaining her perfectly still, mannequin-like pose amidst the camera motion.\n\n[Shot 3] At 00:03.000, the shot cuts to an outdoor surreal composition, whose keyframe corresponds to <Picture 3>. The setting features a bright blue ocean and a clear sky in the background. <Subject 1>, now wearing a black textured swim cap featuring geometric triangular patterns and a sleek black swimsuit, leans dramatically forward over a vivid blue table. In front of her, a glossy red plate holds a perfectly smooth yellow apple, which has a single unlit matchstick pierced upright into its top. A round vanity mirror on a silver stand sits just behind the plate, perfectly reflecting the back of the apple, the matchstick, and a sliver of the ocean. The camera tracks slowly to the right as <Subject 1> continues to lean closer to the apple, her lips slightly parted. The natural sunlight creates sharp, defined shadows on the blue table, while the ocean waves in the background gently ripple and shift, adding environmental dynamism to the editorial shot.\n\n[Shot 4] At 00:05.000, the shot cuts to the concluding sequence, anchored by <Picture 4>. The scene shifts abruptly to a highly abstract, ethereal presentation. A heavily blurred, glowing white humanoid head and neck in profile are silhouetted against a soft blue-gray gradient background. The figure appears ghost-like, devoid of distinct facial features. The camera holds a static frame as the white silhouette exhibits a subtle, vibrating motion, its edges smearing gently into the blue background. After this brief, haunting movement, the figure completely freezes in place, providing a stark, arresting final image that concludes the dynamic fashion showcase.\n\noverall_soundscape:\nThe video features a stylized, rhythmic soundscape with subtle, crisp Foley effects like fabric swishes, ocean ripples, and gentle air movements synchronized to the camera motions, enhancing the high-end editorial aesthetic.\n\nnon_diegetic_music:\nA punchy, dynamic electronic beat with a fast tempo, ticking hi-hats, and heavy bass serves as the driving soundtrack, matching the high-energy, rapid-fire cuts of the fashion vignettes.\n"
  },
  {
    id: "video-edit", icon: "film", kind: "six",
    title: "视频编辑 + 音频参考（六段式）", tag: "video editing + audio reference + audio reuse",
    desc: "官方 Ref2VA 示例：整片编辑源视频，<Audio 1> 同步音轨复用、<Audio 2> 音色参考",
    text: "subject_definitions:\n<Subject 1> is the coffee-shop environment in <Picture 1>, featuring an exposed brick wall, an orange tufted sofa with patterned pillows, a neon sign, and a wooden coffee table.\n<Subject 2> is the fluffy white Samoyed in <Picture 2>, <Picture 3>, and <Picture 4>, with thick white fur, pointed ears, a dark nose, and a curved tail.\n<Subject 3> is the young blonde woman in <Video 1>, with long blonde hair and a light-pink button-down shirt with rolled-up sleeves.\n<Subject 4> is the young man in <Video 2>, with short wavy brown hair and a dark-grey hoodie with drawstrings.\n<Audio 1> is the voice-timbre reference for <Subject 3> (S1), containing a spoken English vocal layer.\n\nsummary:\n[reference generation + audio reference] The target video shows <Subject 3> eating a cookie in <Subject 1>. <Subject 4> enters with <Subject 2>, which lunges toward the cookie. The three-shot exchange uses <Audio 1> as the voice-timbre reference for <Subject 3> and ends with a canned audience laugh.\n\nretention_analysis:\n<Subject 1> (appears in [Shot 1], [Shot 2], [Shot 3]): fully_preserved - the exposed brick wall, orange tufted sofa, patterned pillows, neon sign, and wooden coffee table are retained.\n<Subject 2> (appears in [Shot 1], [Shot 2]): fully_preserved - the Samoyed's thick white fur, pointed ears, dark nose, and curved tail are retained.\n<Subject 3> (appears in [Shot 1], [Shot 2], [Shot 3]): fully_preserved - the blonde woman's identity, long hair, and light-pink shirt are retained.\n<Subject 4> (appears in [Shot 1], [Shot 2]): fully_preserved - the young man's short wavy brown hair and dark-grey hoodie are retained.\n<Audio 1>: reference - its vocal timbre guides the dialogue delivery of <Subject 3> without copying the original signal.\n\ndetailed_description:\nThe target video uses a realistic multi-camera sitcom style with warm indoor lighting.\n[Shot 1] A medium shot establishes <Subject 1>, the coffee shop with its exposed brick wall, orange tufted sofa, patterned pillows, neon sign, and wooden coffee table. <Subject 3> (S1), the young woman with long blonde hair and a light-pink button-down shirt with rolled-up sleeves, sits on the sofa holding a chocolate-chip cookie. From the left, <Subject 4>, the young man with short wavy brown hair and a dark-grey hoodie with drawstrings, enters holding the leash of <Subject 2>, the thick-furred white Samoyed with pointed ears, a dark nose, and a curved tail. The dog lunges toward the cookie and pulls the leash taut. <Subject 3> (S1) jerks her hand back and, using the clear youthful voice timbre referenced from <Audio 1>, exclaims with light annoyance, <d>[English] Hey! Watch your dog!</d> She closes her lips and guards the cookie while <Subject 4> pulls the dog back.\n[Shot 2] At 00:03.000, the shot cuts to a close-up of <Subject 4> (S2), the young man in the dark-grey hoodie from Shot 1, sitting beside <Subject 3> on the sofa and holding <Subject 2> securely in his arms. <Subject 4> (S2) says in a casual young male voice with a playful tone and an easy conversational pace, <d>[English] He just likes cookies more than me.</d> He closes his mouth into an apologetic smile and strokes the dog's thick white fur.\n[Shot 3] At 00:05.000, the shot cuts to a close-up of <Subject 3> (S1), the blonde woman in the light-pink shirt from Shot 1. Her annoyance softens as she looks toward the Samoyed. <Subject 3> (S1) replies in the same clear youthful voice referenced from <Audio 1> with an amused cadence, <d>[English] Well, he has good taste at least.</d> She smiles and raises the cookie in a small toast-like gesture. A classic canned audience laugh begins immediately after the line and continues through the final frame.\n\noverall_soundscape:\nSoft indoor coffee-shop room tone continues throughout the scene.\n\nnon_diegetic_music:\nN/A\n"
  },
  {
    id: "base-t2va", icon: "spark", kind: "base",
    title: "T2VA 纯文本（三字段）", tag: "基础三字段",
    desc: "官方指南 Case 1：无参考图，integrated_multimodal_description 内联 [Shot 1] / [Shot 2]",
    text: "integrated_multimodal_description: [Shot 1] Live-action, cinematic, a medium-wide shot frames a baker opening the shutters of a small street bakery before sunrise. The camera pushes in with small amplitude at slow speed as the middle-aged baker with a calm, slightly raspy voice (S1) places a fresh loaf on the wooden counter and says: <d>[English] First batch of the morning.</d> [Shot 2] At 00:05.000, the camera cuts to a close-up of steam rising from the sliced bread while the baker's final words carry over from the previous shot.\n\noverall_soundscape: Wooden shutters scrape open over a quiet street as trays clink softly inside the bakery. The doorbell rings once, followed by light footsteps and the crisp sound of bread being sliced.\n\nnon_diegetic_music: A soft acoustic-guitar pattern at a moderate tempo, joined by sparse upright-bass notes and a gentle fade at the end.\n"
  },
  {
    id: "base-i2va", icon: "spark", kind: "base",
    title: "I2VA 首帧图（对齐指令 + 三字段）", tag: "基础三字段",
    desc: "官方指南 Case 2：首帧 <Picture 1> + 对齐指令句 + 三字段",
    text: "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.\n\nintegrated_multimodal_description: [Shot 1] Live-action, cinematic, the young woman shown in <Picture 1> remains beside the rain-covered train window, preserving her appearance, clothing, seat position, and the carriage layout. The camera trucks right with small amplitude at slow speed as she lifts her gaze from the folded letter toward the passing city lights. Her reflection moves across the glass while the quiet, breathy young woman (S1) says: <d>[English] I get off at the next station.</d> She folds the letter along its existing crease.\n\noverall_soundscape: The train wheels produce a steady metallic rhythm beneath a low ventilation hum. Rain ticks against the window while paper rustles softly in her hands.\n\nnon_diegetic_music: Sustained cello notes at a slow tempo with widely spaced piano tones, gradually decreasing in volume.\n"
  }
];

// Style phrases from the official writing guide. Base three-field mode writes
// them inline right after [Shot 1]; six-section mode uses a separate style
// sentence at the top of detailed_description.
const STYLE_PHRASES = [
  { en: "Live-action, cinematic, ", zh: "真人实拍 · 电影感", desc: "官方指南最常见开头" },
  { en: "2D-animated, ", zh: "二维动画", desc: "手绘 / 二维动画风格" },
  { en: "3D CG, ", zh: "三维 CG", desc: "三维计算机图形风格" },
  { en: "claymation, ", zh: "黏土定格", desc: "黏土动画 / 定格质感" },
  { en: "watercolor, ", zh: "水彩", desc: "水彩手绘风格" },
  { en: "vintage film, ", zh: "复古胶片", desc: "老胶片质感、颗粒与褪色" },
];
const STYLE_SENTENCE = [
  { en: "realistic photographic style. ", zh: "写实摄影风格" },
  { en: "cinematic live-action style. ", zh: "电影感真人实拍风格" },
  { en: "2D-animated style. ", zh: "二维动画风格" },
  { en: "3D CG style. ", zh: "三维 CG 风格" },
  { en: "claymation style. ", zh: "黏土定格风格" },
  { en: "watercolor style. ", zh: "水彩风格" },
  { en: "vintage film style. ", zh: "复古胶片风格" },
];

// Official cut verbs after a shot timestamp (guide 4.2) and the Part One
// alignment instructions (I2VA / FL2VA / L2VA).
const CUT_PHRASES = [
  { en: "the shot cuts to ", zh: "镜头切到 ", desc: "官方常用切镜动词" },
  { en: "the camera cuts to ", zh: "画面切到 ", desc: "把切镜写成摄影机动作" },
  { en: "the shot transitions to ", zh: "镜头过渡到 ", desc: "官方允许的普通切镜写法" },
  { en: "the shot changes to ", zh: "镜头切换到 ", desc: "官方允许的普通切镜写法" },
  { en: "the shot switches to ", zh: "镜头转到 ", desc: "官方允许的普通切镜写法" },
];

function instructionTemplates(src, duration) {
  const d = Number(duration);
  const secStr = (Number.isFinite(d) && d > 0 ? d : 8).toFixed(2);
  const lastShot = Math.max(1, maxShotNumber(src));
  return [
    { key: 'I2VA', label: 'I2VA 首帧 · For the target video, at 0.00 seconds…',
      en: 'For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.',
      desc: '首帧图：固定写在整篇最前，空一行再接三字段；<Picture 1> 作为 [Shot 1] 的 0.00 秒首帧' },
    { key: 'FL2VA', label: 'FL2VA 首尾帧 · How the reference pictures align…',
      en: 'How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from [Shot ' + lastShot + ']) aligns with the ' + secStr + '-second mark of the target video.',
      desc: '首帧 + 尾帧：图片 1 对齐 0.00 秒、图片 2 对齐结尾 ' + secStr + ' 秒（取当前时长参数）' },
    { key: 'L2VA', label: 'L2VA 尾帧 · How the reference pictures align…',
      en: 'How the reference pictures align with the target video — <Picture 1> (from [Shot ' + lastShot + ']) aligns with the ' + secStr + '-second mark of the target video.',
      desc: '仅尾帧：图片 1 对齐结尾 ' + secStr + ' 秒（取当前时长参数）' }
  ];
}

function shotOneOpenings(src, media) {
  const labels = parseDefinedLabels(src);
  const has = (kind, n) => labels.some(d => d.kind === kind && d.n === n) || (media || []).some(m => m && !m.unpaired && m.kind === kind && m.n === n);
  const pairs = [];
  if (has('video', 1)) pairs.push({ en: 'The shot begins from the source <Video 1>, showing ', zh: '镜头从源视频 <Video 1> 开始，画面是 ', desc: '视频编辑 / 续写：从源视频开场（官方示例句式）' });
  if (has('picture', 1)) {
    pairs.push({ en: 'The shot begins with <Picture 1> as the first frame. ', zh: '镜头以 <Picture 1> 作为首帧开始。 ', desc: '首帧图生视频：以 <Picture 1> 作为首帧开场' });
    pairs.push({ en: 'The shot begins from <Picture 1>. ', zh: '镜头从 <Picture 1> 开始。 ', desc: '多关键帧分镜：从 <Picture 1> 开始' });
  }
  if (!pairs.length) {
    pairs.push({ en: 'The shot begins with <Picture 1> as the first frame. ', zh: '镜头以 <Picture 1> 作为首帧开始。 ', desc: '首帧图生视频句式（还没接入图片素材，编号按实际改）' });
    pairs.push({ en: 'The shot begins from <Picture 1>. ', zh: '镜头从 <Picture 1> 开始。 ', desc: '多关键帧分镜句式（还没接入图片素材，编号按实际改）' });
  }
  return pairs;
}

/* =====================================================================
 * 2. Pure logic: numbering, context detection, literal structure analysis
 * ===================================================================== */
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function countMatches(text, re) {
  re.lastIndex = 0;
  let n = 0, m;
  while ((m = re.exec(text))) n++;
  return n;
}
function maxTagNumber(text, tagKind) {
  const re = new RegExp('<' + tagKind + '\\s+(\\d+)>', 'gi');
  let max = 0, m;
  while ((m = re.exec(text))) { const n = parseInt(m[1], 10); if (n > max) max = n; }
  return max;
}
function nextTagNumber(text, tagKind) { return maxTagNumber(text, tagKind) + 1; }
// Allocate the lowest unused <Subject N> from definitions, not from every mention
// in the body: if the body already mentions <Subject 1>/<Subject 2> but nothing is
// defined yet, the first definition should still start at <Subject 1>.
function nextFreeSubjectNumber(text) {
  const defined = new Set(parseSubjectDefs(text).map(d => d.n));
  let n = 1;
  while (defined.has(n)) n++;
  return n;
}
function countTagUsage(text, tagKind, n) {
  return countMatches(text, new RegExp('<' + tagKind + '\\s+' + n + '>', 'gi'));
}
function maxSpeakerNumber(text) {
  const re = /\(S([^)]*)\)/g;
  let max = 0, m;
  while ((m = re.exec(text))) {
    for (const part of m[1].split(',')) {
      const mm = /^S?(\d+)$/.exec(part.trim());
      if (mm) max = Math.max(max, parseInt(mm[1], 10));
    }
  }
  return max;
}
function nextSpeaker(text) { return maxSpeakerNumber(text) + 1; }
function maxShotNumber(text) {
  const re = /\[Shot\s*(\d+)\]/gi;
  let max = 0, m;
  while ((m = re.exec(text))) max = Math.max(max, parseInt(m[1], 10));
  return max;
}
function nextShot(text) { return maxShotNumber(text) + 1; }

function mediaOf(media, kind) { return media.filter(m => m.kind === kind && !m.unpaired).sort((a, b) => a.n - b.n); }
function findMedia(media, kind, n) { return media.find(m => m.kind === kind && m.n === n) || null; }
function tagTextFor(kind, n) { return '<' + KIND_TAG[kind] + ' ' + n + '>'; }

// Section heading line: "subject_definitions:" or "subject_definitions（主体定义）:"
// (existing workflows sometimes append a Chinese annotation and/or use a full-width colon).
const SECTION_LINE_RE = /^([a-z_]+)\s*(?:[（(][^)）]*[)）])?\s*[:：](.*)$/i;

function parseSectionLine(line) {
  const m = SECTION_LINE_RE.exec(String(line || ''));
  if (!m) return null;
  const id = m[1].toLowerCase();
  if (!ALL_SECTION_IDS.has(id)) return null;
  return { id, rest: m[2] || '' };
}

// Which known section contains the character at pos (null outside / before any section).
function sectionAtPos(text, pos) {
  const lines = String(text || '').slice(0, Math.max(0, pos)).split('\n');
  let sec = null;
  for (const line of lines) {
    const h = parseSectionLine(line.trim());
    if (h) sec = h.id;
  }
  return sec;
}

// Read <Subject N> definitions from the subject_definitions section so the @ menu
// can list them. This only mirrors what the user already wrote; nothing is rewritten.
function parseSubjectDefs(text) {
  const found = [];
  const seen = new Set();
  let inDefs = false;
  let cur = null;
  const finish = () => {
    if (!cur) return;
    const desc = cur.desc.replace(/^[\s:：\-—]+/, '').replace(/[\s;；]+$/, '');
    if (!seen.has(cur.n)) {
      seen.add(cur.n);
      found.push({ n: cur.n, tag: '<Subject ' + cur.n + '>', desc });
    }
    cur = null;
  };
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    const hm = parseSectionLine(line);
    if (hm) {
      finish();
      inDefs = hm.id === 'subject_definitions';
      continue;
    }
    if (!inDefs) continue;
    if (!line) { finish(); continue; }
    const sm = /^<Subject\s+(\d+)>\s*(.*)$/i.exec(line);
    if (sm) {
      finish();
      cur = { n: parseInt(sm[1], 10), desc: sm[2] || '' };
      continue;
    }
    // Other definition lines (picture / video / audio slots) are listed from the
    // linked media instead; they end the current subject description.
    if (/^<(Picture|Video|Audio)\s+\d+>/i.test(line)) { finish(); continue; }
    if (cur) cur.desc += (cur.desc ? ' ' : '') + line;
  }
  finish();
  return found.sort((a, b) => a.n - b.n);
}

// How many times <Subject N> is used outside the subject_definitions section.
function countSubjectUses(text, n) {
  const re = new RegExp('<Subject\\s+' + n + '>', 'gi');
  let inDefs = false;
  let count = 0;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    const hm = parseSectionLine(line);
    if (hm) {
      inDefs = hm.id === 'subject_definitions';
      continue;
    }
    if (inDefs) continue;
    re.lastIndex = 0;
    while (re.exec(line)) count++;
  }
  return count;
}

function sectionCandidates(q) {
  const ql = q.toLowerCase();
  return SECTIONS
    .filter(s => s.id.startsWith(ql))
    .sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group])
    .map(s => ({
      kind: 'section',
      label: s.id + ':',
      sub: s.hint,
      group: SECTION_GROUP_LABEL[s.group],
      icon: 'section',
      insert: s.id + ':',
      sectionId: s.id
    }));
}

function makeMediaTagItem(m, text, groupLabel) {
  const tag = m.tag || tagTextFor(m.kind, m.n);
  const used = countTagUsage(text, KIND_TAG[m.kind], m.n);
  return {
    kind: 'tag',
    key: m.kind,
    group: groupLabel || (m.group === 'videoAudios' ? '视频音轨（与同号视频配对）' : KIND_PLURAL[m.kind]),
    label: tag,
    sub: m.name || '',
    icon: KIND_ICON[m.kind],
    thumb: m.thumbUrl || null,
    meta: used ? '已引用 ' + used + ' 次' : '未引用',
    insert: tag + ' ',
    tagKind: KIND_TAG[m.kind]
  };
}

function buildTagItems(text, query, media) {
  const q = query.toLowerCase();
  const match = key => !q || key.startsWith(q);
  const items = [];
  if (match('subject')) {
    const n = nextFreeSubjectNumber(text);
    items.push({
      kind: 'tag', key: 'subject', group: '主体标签',
      label: '<Subject ' + n + '>',
      sub: '下一个未定义的主体编号（从 1 开始，优先补齐空缺）：人物 / 动物 / 物体 / 场景 / 动作',
      icon: 'tag', insert: '<Subject ' + n + '> ', tagKind: 'Subject'
    });
  }
  if (match('picture')) {
    const pics = mediaOf(media, 'picture');
    if (pics.length) pics.forEach(m => items.push(makeMediaTagItem(m, text)));
    else items.push({ kind: 'tag', key: 'picture', group: '参考图片', label: '<Picture 1>', sub: '参考转视频节点的图片槽位还没接入素材', icon: 'image', insert: '<Picture 1> ', tagKind: 'Picture' });
  }
  if (match('video')) {
    const vids = mediaOf(media, 'video');
    if (vids.length) vids.forEach(m => items.push(makeMediaTagItem(m, text)));
    else items.push({ kind: 'tag', key: 'video', group: '参考视频', label: '<Video 1>', sub: '参考转视频节点的视频槽位还没接入素材', icon: 'film', insert: '<Video 1> ', tagKind: 'Video' });
  }
  if (match('audio')) {
    const auds = mediaOf(media, 'audio');
    if (auds.length) auds.forEach(m => items.push(makeMediaTagItem(m, text)));
    else items.push({ kind: 'tag', key: 'audio', group: '参考音频', label: '<Audio 1>', sub: '参考转视频节点的音轨 / 音频槽位还没接入素材', icon: 'music', insert: '<Audio 1> ', tagKind: 'Audio' });
  }
  if (match('d')) {
    const zh = '<d>[Chinese] </d> ';
    const en = '<d>[English] </d> ';
    items.push({ kind: 'tag', key: 'd', group: '对白标签', label: '<d>[Chinese] …</d>', sub: '中文对白 / 歌词：原文写在标签内，光标落在中间', icon: 'dialog', insert: zh, caret: zh.length - 5, tagKind: 'd' });
    items.push({ kind: 'tag', key: 'd', group: '对白标签', label: '<d>[English] …</d>', sub: '英文对白 / 歌词：原文写在标签内，光标落在中间', icon: 'dialog', insert: en, caret: en.length - 5, tagKind: 'd' });
  }
  if (match('scenetrans')) {
    items.push({ kind: 'tag', key: 'scenetrans', group: '跨镜头标记', label: '<scenetrans>', sub: '一句台词跨越切镜：在切口两侧都标记，并写明 continues seamlessly across the cut 等', icon: 'dialog', insert: '<scenetrans>', tagKind: 'scenetrans' });
  }
  if (match('cutoff')) {
    items.push({ kind: 'tag', key: 'cutoff', group: '跨镜头标记', label: '<cutoff>', sub: '台词被片尾截断时标记，并说明音频在片尾被截断', icon: 'dialog', insert: '<cutoff>', tagKind: 'cutoff' });
  }
  return items;
}

function makeSubjectItem(text, d) {
  const used = countSubjectUses(text, d.n);
  return {
    kind: 'subject',
    key: 'subject',
    group: '主体（subject_definitions）',
    label: d.tag,
    sub: d.desc || '在 subject_definitions 中定义的主体',
    icon: 'tag',
    meta: used ? '已引用 ' + used + ' 次' : '未引用',
    insert: d.tag + ' ',
    tagKind: 'Subject'
  };
}

function buildMentionItems(text, query, media, subjects) {
  const q = query.trim().toLowerCase();
  const items = [];
  const defs = subjects || parseSubjectDefs(text);
  for (const d of defs) {
    const hay = [d.tag.toLowerCase(), 'subject', '主体', 'subject ' + d.n, String(d.n), d.desc.toLowerCase()].join(' ');
    if (q && !hay.includes(q)) continue;
    items.push(makeSubjectItem(text, d));
  }
  const sorted = media.filter(m => !m.unpaired).slice().sort((a, b) => (KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)) || (a.n - b.n));
  for (const m of sorted) {
    const tag = m.tag || tagTextFor(m.kind, m.n);
    const hay = [tag.toLowerCase(), m.name.toLowerCase(), KIND_LABEL[m.kind], m.kind, m.kind + ' ' + m.n, KIND_LABEL[m.kind] + ' ' + m.n, m.group === 'videoAudios' ? '音轨 视频音轨' : ''].join(' ');
    if (q && !hay.includes(q)) continue;
    items.push(makeMediaTagItem(m, text));
  }
  return items;
}

function buildRetentionItems(defs, q, isAudio, suffix) {
  const ql = q.toLowerCase();
  const tail = suffix == null ? ' - ' : suffix;
  return defs
    .filter(d => d.value.startsWith(ql))
    .map(d => ({
      kind: 'ret',
      group: isAudio ? '音频保留关系（Audio）' : '视觉保留关系（Subject / Picture / Video）',
      label: d.value,
      sub: d.hint,
      icon: 'shield',
      insert: d.value + tail,
      caret: (d.value + tail).length
    }));
}

function buildBracketItems(text, pos, q, done) {
  const items = [];
  const ql = q.toLowerCase();
  const needsClose = text[pos] !== ']';
  const close = needsClose ? ']' : '';
  const allDoneTasks = done.every(d => TASKS.some(t => t.value === d));
  if (allDoneTasks) {
    for (const t of TASKS) {
      if (done.includes(t.value)) continue;
      if (ql && !t.value.startsWith(ql)) continue;
      items.push({
        kind: 'task',
        group: '任务类型 · summary 行首',
        label: '[' + t.value + ']',
        sub: t.hint,
        icon: 'flag',
        insert: t.value + close,
        caret: t.value.length,
        taskValue: t.value
      });
    }
  }
  const shotish = q === '' || /^s(?:h(?:o(?:t)?)?)?$/i.test(q) || /^shot\s*\d*$/i.test(q);
  if (shotish && allDoneTasks && done.length === 0) {
    const n = nextShot(text);
    const insertShot = 'Shot ' + n + close + (needsClose ? ' ' : '');
    items.push({
      kind: 'task', group: '镜头标记',
      label: '[Shot ' + n + ']',
      sub: '新镜头标签（第一个镜头不带时间戳）',
      icon: 'shot',
      insert: insertShot,
      caret: insertShot.length
    });
    if (needsClose) {
      const pre = 'Shot ' + n + '] At ';
      const timeStr = '00:00.000';
      const insertAt = pre + timeStr + ', ';
      items.push({
        kind: 'task', group: '镜头标记',
        label: '[Shot ' + n + '] At 00:00.000, ',
        sub: '带切镜时间戳；时间会被选中，直接输入即可覆写',
        icon: 'clock',
        insert: insertAt,
        selectStart: pre.length,
        selectEnd: pre.length + timeStr.length
      });
    }
  }
  return items;
}

function getContext(text, pos, media) {
  const before = text.slice(0, pos);
  const lineStart = before.lastIndexOf('\n') + 1;
  const line = before.slice(lineStart);
  let m;

  // Part One alignment instructions contain "<Picture 1>": while typing that
  // line at the top of the document keep the tag menu out of the way so the
  // prediction can complete the whole official sentence.
  if (sectionAtPos(text, pos) == null && /^(?:For the target video|How the reference pictures)/i.test(line)) return null;

  // 1) < tag / dialog
  m = /<\s*([A-Za-z]*)$/.exec(line);
  if (m) {
    const raw = m[0];
    const hasSpace = /\s/.test(raw);
    if (!(hasSpace && !m[1])) {
      const items = buildTagItems(text, m[1], media);
      if (items.length) {
        return { type: 'tag', title: '补全标签', hint: '选中后插入完整标签', start: lineStart + m.index, end: pos, items };
      }
      return null;
    }
  }

  // 2) @ reference: defined <Subject N> + linked media slots
  m = /(^|[^\w@])@([^\s@<]*)$/.exec(line);
  if (m) {
    const start = lineStart + m.index + m[1].length;
    const subjects = parseSubjectDefs(text);
    const items = buildMentionItems(text, m[2], media, subjects);
    let emptyText = '没有匹配的引用项。@ 会列出 subject_definitions 里已定义的 <Subject n>，以及下游「MiniMax H3 参考转视频」节点已接入的图片 / 视频 / 音频标签。';
    if (!subjects.length) emptyText = '还没有可引用的主体：先在 subject_definitions: 段里写一行 <Subject 1> ... 定义主体（之后输入 @ 就会出现），也可以在这里引用下游参考转视频节点已接入的图片 / 视频 / 音频标签。';
    return {
      type: 'media', title: '引用主体 / 素材',
      hint: items.length ? '插入已定义的主体或下游参考素材标签' : '',
      start, end: pos, items, emptyText
    };
  }

  // 3) (S speaker
  m = /\(S(\d*)$/.exec(line);
  if (m) {
    const num = m[1] ? parseInt(m[1], 10) : nextSpeaker(text);
    if (num >= 1) {
      const items = [{
        kind: 'speaker', group: '说话人',
        label: '(S' + num + ')',
        sub: m[1] ? '按已输入的数字补全括号' : '下一个说话人编号（按首次发声顺序递增）',
        icon: 'mic',
        insert: '(S' + num + ') ',
        caret: ('(S' + num + ') ').length
      }];
      return { type: 'speaker', title: '说话人编号', start: lineStart + m.index, end: pos, items };
    }
  }

  // 4) line-start [ : task types + shots
  m = /^\s*\[([^\]]*)$/.exec(line);
  if (m) {
    const inner = m[1];
    const parts = inner.split('+');
    const q = (parts[parts.length - 1] || '').trim();
    const done = parts.slice(0, -1).map(s => s.trim()).filter(Boolean);
    const items = buildBracketItems(text, pos, q, done);
    if (!items.length) return null;
    const bracketIdx = m[0].indexOf('[');
    let start = lineStart + bracketIdx + 1;
    if (inner.includes('+')) {
      const lastPlus = inner.lastIndexOf('+');
      start = lineStart + bracketIdx + 1 + lastPlus + 1;
      while (start < pos && text[start] === ' ') start++;
    }
    return {
      type: 'task',
      title: done.length ? '追加任务类型' : 'summary 任务类型前缀',
      hint: done.length ? '继续组合，或按 Esc 结束' : '选中后光标停在 ] 前，输入 + 可追加组合',
      start, end: pos, items, bracket: true
    };
  }

  // 5) retention markers (visual / audio), only inside retention_analysis.
  //    Accepts both "<Subject 1> ...: fully_preserved - ..." and "<Subject 1>（fully_preserved）：..."
  //    (typing ":" / "：" or "（" / "(" after the tag opens the candidate list).
  const secNow = sectionAtPos(text, pos);
  if (secNow === 'retention_analysis') {
    const nl = text.indexOf('\n', pos);
    const afterLine = text.slice(pos, nl < 0 ? text.length : nl);
    const atLineEnd = afterLine.trim() === '';
    const visColon = /^(?:<Subject\s+\d+>|<Picture\s+\d+>|<Video\s+\d+>)[^\n]*?[:：]\s*([a-z_]*)$/;
    const visParen = /^(?:<Subject\s+\d+>|<Picture\s+\d+>|<Video\s+\d+>)\s*[（(]\s*([a-z_]*)$/;
    const audColon = /^<Audio\s+\d+>[^\n]*?[:：]\s*([a-z_]*)$/;
    const audParen = /^<Audio\s+\d+>\s*[（(]\s*([a-z_]*)$/;
    let isAudio = false, suffix = ' - ', form = '';
    let rm = atLineEnd ? audColon.exec(line) : null;
    if (rm) { isAudio = true; form = 'colon'; }
    if (!rm && atLineEnd) { rm = audParen.exec(line); if (rm) { isAudio = true; form = 'paren'; suffix = '）'; } }
    if (!rm && atLineEnd) { rm = visColon.exec(line); if (rm) form = 'colon'; }
    if (!rm && atLineEnd) { rm = visParen.exec(line); if (rm) { form = 'paren'; suffix = '）'; } }
    if (rm) {
      const q = rm[1] || '';
      const items = buildRetentionItems(isAudio ? AUDIO_RETENTION : VISUAL_RETENTION, q, isAudio, suffix);
      if (items.length) {
        return {
          type: 'retention',
          title: isAudio ? '保留标记 · 音频' : '保留标记 · 视觉',
          hint: form === 'paren' ? '选中后自动补全右括号' : '选中后自动补 " - "',
          start: pos - q.length, end: pos, items
        };
      }
      return null;
    }
  }

  // 6) N/A for silent non_diegetic_music
  if (/^N(?:\/A?)?$/.test(line) && line !== 'N/A') {
    let prev = '';
    let j = lineStart - 1;
    while (j >= 0) {
      const ls = before.lastIndexOf('\n', j - 1) + 1;
      const seg = before.slice(ls, j);
      if (seg.trim() !== '') { prev = seg.trim(); break; }
      j = ls - 1;
    }
    if (/^non_diegetic_music:\s*$/.test(prev)) {
      return {
        type: 'na', title: '配乐留空', start: lineStart, end: pos,
        items: [{ kind: 'na', group: '配乐', label: 'N/A', sub: '不需要配乐：明确写 N/A，不要留空', icon: 'music', insert: 'N/A', caret: 3 }]
      };
    }
  }

  // 7) line-start section header.
  //     At least 3 letters: 2 letters opened the menu for ordinary words at the
  //     start of a line ("In ...", "Red ...", "No ...") and it vanished again a
  //     key later — a visible flash while writing prose.
  m = /^([A-Za-z_]{3,})$/.exec(line);
  if (m) {
    const items = sectionCandidates(m[1]);
    if (items.length) {
      return { type: 'section', title: '段落标题', hint: '段名固定英文，选中后自动换行', start: lineStart, end: pos, items };
    }
  }

  // 8) inline [Shot (skip `<d>[` which is the dialogue language tag)
  m = /\[(?:S(?:h(?:o(?:t)?)?)?)?\s*(\d*)$/i.exec(line);
  if (m && line[m.index - 1] !== '>') {
    const n = nextShot(text);
    const start = lineStart + m.index;
    const shotTag = '[Shot ' + n + ']';
    const insertShot = shotTag + ' ';
    const pre = shotTag + ' At ';
    const timeStr = '00:00.000';
    const insertAt = pre + timeStr + ', ';
    const items = [
      { kind: 'shot', group: '镜头标记', label: shotTag, sub: '新镜头标签', icon: 'shot', insert: insertShot, caret: insertShot.length },
      { kind: 'shot', group: '镜头标记', label: insertAt.trimEnd(), sub: '带切镜时间戳；时间会被选中，直接输入即可覆写', icon: 'clock', insert: insertAt, selectStart: pre.length, selectEnd: pre.length + timeStr.length }
    ];
    return { type: 'shot', title: '镜头标记', hint: '镜头号自动递增', start, end: pos, items };
  }

  return null;
}

/* =====================================================================
 * 2b. 智能预测：基于 H3 固定格式与已写内容做字面建议，不分析语义、不自动改写
 *     （交互层只展示候选；Tab 或点击才插入，Esc 忽略）
 * ===================================================================== */
function cjkCount(s) {
  const m = String(s || '').match(/[\u4e00-\u9fff]/g);
  return m ? m.length : 0;
}

function preferZhLang(text, pos) {
  const sample = String(text || '').slice(Math.max(0, pos - 1600), pos);
  const zhDef = (sample.match(/<(?:Subject|Picture|Video|Audio)\s+\d+>\s*(?:是|为)/g) || []).length;
  const enDef = (sample.match(/<(?:Subject|Picture|Video|Audio)\s+\d+>\s*(?:is|are)\b/gi) || []).length;
  if (zhDef || enDef) return zhDef >= enDef;
  const cjk = cjkCount(sample);
  const lat = (sample.match(/[A-Za-z]/g) || []).length;
  // A Chinese word (2+ consecutive Han characters) is a reliable signal even
  // inside English-heavy H3 syntax like "[Shot 1] 女孩 (S1) ".
  if (/[\u4e00-\u9fff]{2,}/.test(sample)) return true;
  // Isolated Chinese characters embedded in English prose (e.g. "a 福 character")
  // should not flip every bilingual suggestion to Chinese-first.
  if (cjk === 0) return lat === 0; // empty document: default to Chinese-first
  return cjk >= 3;
}

// Turn [{en, zh, desc, label?}] into bilingual candidate rows: the language matching
// what the user is writing comes first, its counterpart second; every row shows both.
function pairCandidates(pairs, preferZh, iconName) {
  const out = [];
  const push = (p, lang) => {
    const ins = lang === 'zh' ? p.zh : p.en;
    if (!ins) return;
    const trimmed = String(ins).trim();
    const other = lang === 'zh' ? p.en : p.zh;
    const sub = [lang === 'zh' ? '中文写法' : '英文写法'];
    if (other && String(other).trim() !== trimmed) sub.push((lang === 'zh' ? '英文：' : '中文：') + String(other).trim());
    if (p.desc) sub.push(p.desc);
    const item = {
      label: p.label != null ? p.label : trimmed,
      sub: sub.join(' · '),
      insert: ins,
      icon: p.icon || iconName || 'spark'
    };
    if (p.caret != null) item.caret = p.caret;
    if (p.selectStart != null) item.selectStart = p.selectStart;
    if (p.selectEnd != null) item.selectEnd = p.selectEnd;
    if (p.group) item.group = p.group;
    out.push(item);
  };
  for (const p of pairs) push(p, preferZh ? 'zh' : 'en');
  for (const p of pairs) push(p, preferZh ? 'en' : 'zh');
  return out;
}

function parseDefinedLabels(text) {
  const out = [];
  const seen = new Set();
  let inDefs = false;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    const h = parseSectionLine(line);
    if (h) { inDefs = h.id === 'subject_definitions'; continue; }
    if (!inDefs) continue;
    const m = /^<(Subject|Picture|Video|Audio)\s+(\d+)>/i.exec(line);
    if (!m) continue;
    const kind = m[1].toLowerCase();
    const n = parseInt(m[2], 10);
    const id = kind + ':' + n;
    if (seen.has(id)) continue;
    seen.add(id);
    const cap = kind.charAt(0).toUpperCase() + kind.slice(1);
    out.push({ kind, n, tag: '<' + cap + ' ' + n + '>' });
  }
  return out;
}

function retentionCoveredLabels(text) {
  const set = new Set();
  let inRet = false;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    const h = parseSectionLine(line);
    if (h) { inRet = h.id === 'retention_analysis'; continue; }
    if (!inRet) continue;
    const m = /^<(Subject|Picture|Video|Audio)\s+(\d+)>/i.exec(line);
    if (m) set.add(m[1].toLowerCase() + ':' + parseInt(m[2], 10));
  }
  return set;
}

function previousNonEmptyLine(text, lineStart) {
  const lines = String(text || '').slice(0, Math.max(0, lineStart)).split('\n');
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].trim() !== '') return lines[i].trim();
  return '';
}

function fmtClockSeconds(sec) {
  sec = Math.max(0, Math.round(sec * 1000) / 1000);
  const mm = Math.floor(sec / 60);
  const ss = (sec - mm * 60).toFixed(3).padStart(6, '0');
  return String(mm).padStart(2, '0') + ':' + ss;
}

function mediaSourceItem(mm) {
  const tag = mm.tag || tagTextFor(mm.kind, mm.n);
  const kindText = mm.group === 'videoAudios' ? '视频音轨' : (KIND_LABEL[mm.kind] || '素材');
  return {
    label: tag,
    sub: '中文：参考' + kindText + ' ' + mm.n + (mm.name ? '（' + mm.name + '）' : '') + ' · 标签中英正文通用',
    insert: tag + ' ',
    icon: KIND_ICON[mm.kind] || 'image',
    thumb: mm.thumbUrl || null,
    group: mm.group === 'videoAudios' ? '视频音轨（与同号视频配对）' : (KIND_PLURAL[mm.kind] || '参考素材')
  };
}

function getPrediction(text, pos, media, extra) {
  const src = String(text || '');
  pos = Math.max(0, Math.min(src.length, pos == null ? src.length : pos));
  const before = src.slice(0, pos);
  const lineStart = before.lastIndexOf('\n') + 1;
  const line = before.slice(lineStart);
  let lineEnd = src.indexOf('\n', pos);
  if (lineEnd < 0) lineEnd = src.length;
  const afterLine = src.slice(pos, lineEnd);
  const atLineEnd = /^\s*$/.test(afterLine);
  if (!atLineEnd) return null;
  const lineEmpty = /^\s*$/.test(line);
  const sec = sectionAtPos(src, pos);
  const preferZh = preferZhLang(src, pos);
  const mediaArr = (media || []).filter(m => m && !m.unpaired);
  const sortedMedia = mediaArr.slice().sort((a, b) => (KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)) || (a.n - b.n));
  let m;

  // —— 运镜（官方三要素：运动类型 + 幅度 + 速度）——
  //     Typing the start of a move ("The camera pu") keeps the popup open and filters
  //     the move list; once a complete move + space is typed it switches to modifiers.
  const camM = /\bThe\s+camera\s+([^,.;\n]*)$/i.exec(line);
  if (camM) {
    const raw = camM[1];
    const camItem = (mv) => ({
      label: mv.ins,
      sub: '中文：' + mv.zh + (mv.desc ? ' · ' + mv.desc : '') + ' · 官方词：' + mv.en,
      insert: mv.ins + ' ',
      icon: 'film',
      group: '运动类型（点下方「参照表」看中英对照）'
    });
    const camList = (moves) => ({
      type: 'camera', title: '运镜 · 运动类型',
      desc: '官方三要素 = 运动类型 + 幅度 + 速度；幅度、速度只在有意义时加。完整中英对照见「参照表」',
      items: moves.map(camItem), guideGroup: 'camera'
    });
    const camMods = (mods) => ({
      type: 'camera-mod', title: '运镜 · 幅度 / 速度',
      desc: '官方规则：后缀只在有意义时加；with small/large amplitude、at slow/fast speed',
      items: (mods || CAMERA_MODS).map(mv => ({
        label: mv.en,
        sub: '中文：' + mv.zh + ' · ' + mv.desc + ' · 可省略',
        insert: mv.en + ' ',
        icon: 'clock',
        group: '幅度 / 速度（可选；中幅度与常速通常不写）'
      })),
      guideGroup: 'camera'
    });
    const completeMove = CAMERA_MOVES.find(mv => mv.ins && (mv.ins.toLowerCase() + ' ') === raw.toLowerCase());
    if (completeMove) return camMods();
    // move typed + part of a modifier ("The camera zooms in w") -> filter modifiers
    const moveSpace = CAMERA_MOVES.find(mv => mv.ins && raw.toLowerCase().startsWith(mv.ins.toLowerCase() + ' '));
    if (moveSpace) {
      const rest = raw.slice(moveSpace.ins.length + 1);
      const rl = rest.toLowerCase();
      const mods = CAMERA_MODS.filter(mv => mv.en.toLowerCase().startsWith(rl));
      if (mods.length) return Object.assign(camMods(mods), { start: pos - rest.length, end: pos });
    }
    const q = raw.toLowerCase();
    const moves = CAMERA_MOVES.filter(mv => mv.ins && (mv.ins.toLowerCase() + ' ').startsWith(q));
    // start/end so accepting replaces the typed prefix ("The camera pu" + Tab -> "The camera pushes in ")
    if (moves.length) return Object.assign(camList(moves), { start: pos - raw.length, end: pos });
  }
  if (/(?:^|[\s，。；：、,.;])(?:镜头|摄像机|相机)\s*$/.test(line)) {
    const items = CAMERA_MOVES.filter(mv => mv.zhIns).map(mv => ({
      label: mv.zhIns,
      sub: '中文写法 · 英文官方词：' + mv.en + '（句式：The camera ' + (mv.ins || mv.en) + '）' + (mv.desc ? ' · ' + mv.desc : ''),
      insert: mv.zhIns + ' ',
      icon: 'film',
      group: '中文运镜（对照官方英文词表）'
    }));
    return {
      type: 'camera-zh', title: '运镜 · 中文写法',
      desc: '与官方运镜词表一一对应；完整中英对照见「参照表」',
      items, guideGroup: 'camera'
    };
  }

  // —— 说话人与对白模板 ——
  m = /\(S\d+(?:,S\d+)*\)\s+([A-Za-z]*)$/.exec(line);
  if (m && 'says'.startsWith(m[1].toLowerCase())) {
    const mk = (ins0, sub, label) => {
      const insert = ins0 + ' ';
      return {
        label: label || ins0,
        sub,
        insert,
        caret: insert.indexOf('</d>') >= 0 ? insert.indexOf('</d>') : insert.length,
        icon: 'dialog',
        group: '对白模板（把动词和 <d> 一次写好）'
      };
    };
    const enSay = mk('says: <d>[English] </d>', '说（英文台词）· <d> 内先写语言标签再写原话；语气、说话人写在 <d> 外面');
    const zhSay = mk('says: <d>[Chinese] </d>', '说（中文台词）· 原话逐字写进 <d> 内，不翻译不改写');
    const enVo = mk('says in an off-screen voiceover: <d>[English] </d>', '画外音（官方固定短语）· 后面补一句 on-screen 角色嘴唇保持闭合');
    const zhVo = mk('says in an off-screen voiceover: <d>[Chinese] </d>', '画外音（中文台词）· 同样要补嘴唇保持闭合');
    const items = preferZh ? [zhSay, enSay, zhVo, enVo] : [enSay, zhSay, enVo, zhVo];
    return {
      type: 'speaker', title: '对白模板',
      desc: '说话人 (Sx) 后面可直接补 says / 画外音模板；中文台词用 [Chinese]，英文台词用 [English]',
      start: pos - m[1].length, end: pos,
      items
    };
  }
  m = /<d>\[\s*([A-Za-z]*)$/.exec(line);
  if (m) {
    const q = m[1].toLowerCase();
    const items = DIALOG_LANGS
      .filter(([en]) => en.toLowerCase().startsWith(q))
      .map(([en, zh]) => ({
        label: '[' + en + ']',
        sub: '对白语言标签 · 中文：' + zh + ' · 标签后接原话，逐字保留',
        insert: en + '] ',
        icon: 'dialog',
        group: '语言标签（写在 <d> 内最前面）'
      }));
    if (!items.length) return null;
    return {
      type: 'dlang', title: '对白语言标签',
      desc: '格式：<d>[English] 原话</d> 或 <d>[Chinese] 原话</d>；语言标签后接空格再写原话',
      items, start: pos - m[1].length, end: pos
    };
  }

  // —— 基础模式对齐指令（I2VA / FL2VA / L2VA）：写在整篇最前面 ——
  if (sec == null) {
    const lead = line.replace(/^\s+/, '');
    if (lead.length >= 3 && /^[A-Za-z]/.test(lead)) {
      const q0 = lead.toLowerCase();
      const hits = instructionTemplates(src, extra && extra.duration)
        .filter(t => t.en.length > q0.length && t.en.toLowerCase().startsWith(q0));
      if (hits.length) {
        return {
          type: 'instruction', title: '基础模式 · 对齐指令',
          desc: '官方固定句：写在整篇最前面，空一行再接 integrated_multimodal_description / overall_soundscape / non_diegetic_music',
          start: pos - lead.length, end: pos,
          items: hits.map(t => ({
            label: t.label,
            sub: t.desc + ' · 完整句：' + t.en,
            insert: t.en + '\n\n',
            icon: 'flag',
            group: '对齐指令（写在最前，选中后自动空一行）'
          }))
        };
      }
    }
  }

  // —— subject_definitions 定义行 ——
  if (sec === 'subject_definitions') {
    // Keep the predicate popup alive while the first letters are being typed
    // (i / is / 是 / 为); accepting replaces the typed prefix with the full word + space.
    m = /^\s*<Subject\s+(\d+)>\s+([A-Za-z\u4e00-\u9fff]*)$/i.exec(line);
    if (m) {
      const w = m[2];
      const wl = w.toLowerCase();
      const desc = '定义主体：说明这个主体是谁 / 是什么；后面可接来源素材 <Picture n> / <Video n> / <Audio n>';
      let items;
      if (!w) {
        items = pairCandidates([{ en: 'is ', zh: '是 ', desc }], preferZh, 'spark');
      } else {
        const enOk = 'is'.startsWith(wl);
        const zhOk = '是'.startsWith(w) || '为'.startsWith(w);
        if (!enOk && !zhOk) return null;
        if (enOk) items = pairCandidates([{ en: 'is ', desc }], false, 'spark');
        else items = pairCandidates([{ zh: (w === '为' ? '为 ' : '是 '), desc }], true, 'spark');
        items = items.map(it => Object.assign({}, it, { group: '谓语（官方英文 is · 中文 是 / 为）' }));
      }
      return {
        type: 'def-pred', title: '主体定义 · 谓语',
        desc: '官方写法：<Subject n> is …；中文写法：<Subject n> 是 …；两种都可在下方切换',
        start: pos - w.length, end: pos,
        items
      };
    }
    m = /^\s*<Subject\s+(\d+)>\s+(?:is|是|为)\s+$/i.exec(line);
    if (m) {
      let items = sortedMedia.map(mediaSourceItem);
      if (!items.length) {
        items = parseDefinedLabels(src).filter(d => d.kind !== 'subject').map(d => ({
          label: d.tag,
          sub: '已在 subject_definitions 定义 · 标签中英正文通用',
          insert: d.tag + ' ',
          icon: d.kind === 'picture' ? 'image' : (d.kind === 'video' ? 'film' : 'music')
        }));
      }
      if (!items.length) return null;
      return {
        type: 'def-src', title: '主体定义 · 来源素材',
        desc: '从下游参考转视频节点已接入的素材里选来源标签；选完接着写外观 / 场景描述',
        items
      };
    }
    m = /^\s*<Picture\s+(\d+)>\s+$/i.exec(line);
    if (m) {
      const shot = 1;
      const pairs = [
        { en: 'is the first frame of [Shot ' + shot + '], showing ', zh: '是 [Shot ' + shot + '] 的首帧，画面是 ', desc: '首帧锚点（官方示例句式）；图片仅用于定义角色/场景时不要单独写 Picture 行，把来源写进 <Subject> 行' },
        { en: 'is the keyframe of [Shot ' + shot + '], showing ', zh: '是 [Shot ' + shot + '] 的关键帧，画面是 ', desc: '关键帧锚点（按首帧句式改写；镜头号按实际改）' },
        { en: 'is the last frame of [Shot ' + shot + '], showing ', zh: '是 [Shot ' + shot + '] 的尾帧，画面是 ', desc: '尾帧锚点（按首帧句式改写）' },
        { en: 'is a storyboard reference for [Shot ' + shot + '], defining its viewpoint, subject placement, and shot order.', zh: '是 [Shot ' + shot + '] 的分镜参考，定义其视角、主体位置和镜头顺序。', desc: '分镜 / 构图参考（官方示例句式）' }
      ];
      return {
        type: 'def-picture', title: '图片定义 · 帧锚点模板',
        desc: '<Picture n> 只在图片当具体画面锚点 / 分镜参考时单独定义；编号对应下游图片槽位',
        items: pairCandidates(pairs, preferZh, 'image')
      };
    }
    m = /^\s*<Video\s+(\d+)>\s+$/i.exec(line);
    if (m) {
      const pairs = [
        { en: 'is the source video for the target video edit. ', zh: '是目标视频剪辑的源视频。', desc: '编辑 / 修改源视频（官方示例句式）' },
        { en: 'is the source video for the target video continuation. ', zh: '是目标视频续写的源视频。', desc: '从源视频续写 / 延续（把 edit 换成 continuation 的对应写法）' }
      ];
      return {
        type: 'def-video', title: '视频定义 · 整片角色模板',
        desc: '<Video n> 只表示整条视频关系（编辑 / 续写 / 提供运镜与剪辑结构）；具体人物场景用 <Subject n>',
        items: pairCandidates(pairs, preferZh, 'film')
      };
    }
    m = /^\s*<Audio\s+(\d+)>\s+$/i.exec(line);
    if (m) {
      const pairs = [];
      const defs = parseSubjectDefs(src);
      const subjNs = defs.length ? defs.map(d => d.n) : [1];
      for (const sn of subjNs) {
        pairs.push({
          en: 'is the voice-timbre reference for <Subject ' + sn + '> (S1) ',
          zh: '是 <Subject ' + sn + '> (S1) 的音色参考 ',
          desc: '音色参考：只参考音色 / 说话方式，不复制信号；(S1) 按成片首次开口顺序编号，按实际改'
        });
      }
      const vidNs = mediaOf(mediaArr, 'video').map(v => v.n);
      const vs = vidNs.length ? vidNs : [1];
      for (const vn of vs) {
        pairs.push({
          en: 'is the synchronized audio track of <Video ' + vn + '> and is reused in the target video. ',
          zh: '是与 <Video ' + vn + '> 同步的音轨，并在目标视频中复用。',
          desc: '同步音轨：复用源视频自带声音（官方示例句式）'
        });
      }
      return {
        type: 'def-audio', title: '音频定义 · 角色模板',
        desc: '音色参考对应某个 <Subject n> (Sx)；同步音轨对应 <Video n>',
        items: pairCandidates(pairs, preferZh, 'music')
      };
    }
    if (/(?:\bshowing|画面是)\s*$/i.test(line) && /^\s*<Picture\s+\d+>\s+(?:is|是)\b/i.test(line)) {
      const defs = parseSubjectDefs(src);
      const items = defs.map(d => ({
        label: d.tag,
        sub: (d.desc ? d.desc + ' · ' : '') + '已定义主体，跟在 showing / 画面是 后面引用',
        insert: d.tag + ' ',
        icon: 'tag',
        group: '已定义主体（subject_definitions）'
      }));
      if (items.length) {
        return {
          type: 'def-showing', title: '图片定义 · 引用已定义主体',
          desc: '帧锚点句后面常接已定义的 <Subject n>，说明画面里是谁 / 什么',
          items
        };
      }
    }
    if (lineEmpty) {
      const nextN = nextFreeSubjectNumber(src);
      const tag = '<Subject ' + nextN + '>';
      const pairs = [{
        en: tag + ' is ', zh: tag + ' 是 ',
        desc: '下一个主体定义行（编号自动递增）；一行一个主体 / 场景 / 重要道具'
      }];
      return {
        type: 'def-new', title: '主体定义 · 下一行',
        desc: '官方顺序：每个要单独跟踪的主体 / 场景 / 道具一行，<Subject n> is …（英文）或 <Subject n> 是 …（中文）',
        items: pairCandidates(pairs, preferZh, 'spark')
      };
    }
    return null;
  }

  // —— retention_analysis：补全还没写保留关系的标签 ——
  if (lineEmpty && sec === 'retention_analysis') {
    const defs = parseDefinedLabels(src);
    const covered = retentionCoveredLabels(src);
    const missing = defs.filter(d => !covered.has(d.kind + ':' + d.n));
    if (!missing.length) return null;
    const items = missing.map(d => {
      let insert, hint = '';
      if (d.kind === 'subject') { insert = d.tag + ' (appears in [Shot 1]): '; hint = '括号里写出现镜头，按实际改'; }
      else if (d.kind === 'picture') { insert = d.tag + ' ([Shot 1] first frame): '; hint = '括号里写该图作用；不需要可删'; }
      else { insert = d.tag + ': '; }
      const marks = d.kind === 'audio'
        ? 'fully_copy / partially_copy / reference / weak_reference'
        : 'fully_preserved / partially_preserved / attribute_transfer / weak_reference';
      return {
        label: insert.trim(),
        sub: '保留关系条目 · 中文：写它保留 / 迁移 / 复用的方式' + (hint ? ' · ' + hint : '') + ' · 插入后自动弹出标记（' + marks + '）',
        insert, icon: 'shield', group: '还没写保留条目的标签'
      };
    });
    return {
      type: 'ret-missing', title: '保留关系 · 补全未写条目',
      desc: '每个在 subject_definitions 定义过的标签都该有一条保留关系；一行一个，与定义一一对应',
      items
    };
  }

  // —— summary：任务类型前缀 ——
  if (sec === 'summary') {
    let trigger = false;
    if (lineEmpty) {
      const prev = previousNonEmptyLine(src, lineStart);
      const h = parseSectionLine(prev);
      if (h && h.id === 'summary') trigger = true;
    } else if (/^\s*summary\s*(?:[（(][^)）]*[)）])?\s*[:：]\s*$/i.test(line)) {
      trigger = true;
    }
    if (trigger) {
      const prefer = [];
      const add = v => { const t = TASKS.find(x => x.value === v); if (t && !prefer.includes(t)) prefer.push(t); };
      if (/<Video\s+\d+>\s+is\s+the source video for the target video edit/i.test(src)) add('video editing');
      else if (/<Video\s+\d+>\s+is\s+the source video/i.test(src)) add('video continuation');
      add('reference generation');
      if (/<Audio\s+\d+>/.test(src)) add('audio reference');
      for (const t of TASKS) if (!prefer.includes(t)) prefer.push(t);
      const items = prefer.map(t => ({
        label: '[' + t.value + ']',
        sub: t.hint + ' · 中文：' + TASK_ZH[t.value] + ' · 多个任务用 + 组合，如 [reference generation + audio reference]',
        insert: '[' + t.value + '] ',
        icon: 'flag',
        group: '任务类型（写在 summary 开头）'
      }));
      return {
        type: 'summary-task', title: 'summary · 任务类型前缀',
        desc: '官方示例都用 [任务类型] 开头；选中插入完整方括号，需要组合时删掉 ] 后输入 + 会继续补全',
        items
      };
    }
    return null;
  }

  // —— 分镜正文（detailed_description） / 基础模式主时间轴（integrated_multimodal_description） ——
  //     切镜动词 → 首镜开场 / 内联风格 → 风格句 → 下一镜头
  if (sec === 'detailed_description' || sec === 'integrated_multimodal_description') {
    const isBase = sec === 'integrated_multimodal_description';

    // [Shot n] At MM:SS.mmm, <切镜动词>
    const cutM = /^(?:[a-z_]+:\s*)?\[Shot\s+\d+\]\s+At\s+\d{1,2}:\d{2}\.\d{3},\s*([A-Za-z\u4e00-\u9fff ]*)$/i.exec(line);
    if (cutM) {
      const raw = cutM[1];
      const hits = CUT_PHRASES.filter(p => !raw || p.en.startsWith(raw) || p.zh.startsWith(raw));
      if (hits.length) {
        return {
          type: 'cut', title: '切镜 · 切到下一镜头',
          desc: '时间戳后写切镜动词：官方常用 the shot cuts to / the camera cuts to，也允许 transitions / changes / switches',
          start: pos - raw.length, end: pos,
          items: pairCandidates(hits.map(p => ({ en: p.en, zh: p.zh, desc: p.desc })), preferZh, 'shot')
        };
      }
    }

    // [Shot 1] ... (base: inline style phrase; six-section: opening sentence)
    const s1m = /^(?:[a-z_]+:\s*)?\[Shot\s+1\]\s+([A-Za-z0-9 ,.-]*)$/.exec(line);
    if (s1m) {
      const raw = s1m[1];
      if (isBase) {
        const qs = raw.toLowerCase();
        const styles = STYLE_PHRASES.filter(p => !qs || (p.en.toLowerCase().startsWith(qs) && p.en.length > qs.length));
        if (styles.length) {
          return {
            type: 'style', title: '首镜风格 · 基础三字段',
            desc: '官方写法：[Shot 1] 后直接写风格短语（真人电影感 / 二维动画 / 三维 CG / 黏土 / 水彩 / 复古胶片）',
            start: pos - raw.length, end: pos,
            items: styles.map(p => ({
              label: p.en.trim(),
              sub: '中文：' + p.zh + ' · ' + p.desc,
              insert: p.en,
              icon: 'spark',
              group: '风格短语（写在 [Shot 1] 后面）'
            }))
          };
        }
      } else {
        const pairs = shotOneOpenings(src, mediaArr);
        const qo = raw.toLowerCase();
        const hits = pairs.filter(p => !qo || (p.en.toLowerCase().startsWith(qo) && p.en.length > qo.length));
        if (hits.length) {
          return {
            type: 'shot-open', title: '分镜正文 · 首镜开场',
            desc: '官方示例：首镜先用一句风格句，再在 [Shot 1] 写从哪张首帧 / 哪条源视频开始',
            start: pos - raw.length, end: pos,
            items: pairCandidates(hits, preferZh, 'shot')
          };
        }
      }
    }

    // 六段式风格句：The target video is in <style>.
    if (!isBase) {
      const stm = /^\s*(The target video is in)\s+([A-Za-z0-9 -]*)$/i.exec(line);
      if (stm) {
        const raw = stm[2];
        const qs = raw.toLowerCase();
        const hits = STYLE_SENTENCE.filter(p => !qs || (p.en.startsWith(qs) && p.en.length > qs.length));
        if (hits.length) {
          return {
            type: 'style-sentence', title: '分镜正文 · 风格句',
            desc: 'detailed_description 开头先写一句风格句，再写 [Shot 1]；输入 The target video is in 后自动预测风格',
            start: pos - raw.length, end: pos,
            items: hits.map(p => ({
              label: p.en.trim(),
              sub: '中文：' + p.zh + ' · 接在 The target video is in 后面',
              insert: p.en,
              icon: 'spark',
              group: '风格（写完接 . 再另起 [Shot 1]）'
            }))
          };
        }
      }
    }

    if (!lineEmpty) return null;
    const maxShot = maxShotNumber(before);
    if (maxShot < 1) return null;
    let lastSec = null;
    const reAt = /\bAt\s+(\d+):(\d{2})\.(\d{3})/g;
    let mm;
    while ((mm = reAt.exec(before))) lastSec = parseInt(mm[1], 10) * 60 + parseInt(mm[2], 10) + parseInt(mm[3], 10) / 1000;
    const nextT = fmtClockSeconds((lastSec == null ? 0 : lastSec) + 3);
    const n = maxShot + 1;
    const pre = '[Shot ' + n + '] At ' + nextT + ', ';
    const pairs = [
      { en: pre + 'the shot cuts to ', zh: pre + '镜头切到 ', desc: '下一镜头（时间 = 上一镜切镜时间 + 3 秒，可改）' },
      { en: pre + 'the camera cuts to ', zh: pre + '画面切到 ', desc: '另一种普通切镜写法' },
      { en: pre + 'the shot transitions to ', zh: pre + '镜头过渡到 ', desc: '官方允许的普通切镜写法（过渡）' },
      { en: pre + 'the shot changes to ', zh: pre + '镜头切换到 ', desc: '官方允许的普通切镜写法（切换）' },
      { en: pre + 'the shot switches to ', zh: pre + '镜头转到 ', desc: '官方允许的普通切镜写法（转场）' }
    ];
    return {
      type: 'shot-next', title: isBase ? '时间轴 · 下一镜头' : '分镜正文 · 下一镜头',
      desc: '首个镜头不写时间戳；后续镜头用 [Shot N] At MM:SS.mmm, …，时间戳必须严格递增',
      items: pairCandidates(pairs, preferZh, 'shot')
    };
  }

  // —— 空段占位：N/A ——
  if (lineEmpty && (sec === 'non_diegetic_music' || sec === 'overall_soundscape')) {
    const prev = previousNonEmptyLine(src, lineStart);
    const h = parseSectionLine(prev);
    if (h && h.id === sec) {
      const isMusic = sec === 'non_diegetic_music';
      return {
        type: 'na', title: isMusic ? '配乐 · 空段占位' : '环境声 · 空段占位',
        desc: isMusic ? '不需要配乐时明确写 N/A，不要留空' : '全片静音时明确写 N/A，不要留空',
        items: [{
          label: 'N/A',
          sub: isMusic ? '中文：无配乐（官方要求明确写 N/A）' : '中文：无声音 / 全片静音',
          insert: 'N/A',
          icon: isMusic ? 'music' : 'wave'
        }]
      };
    }
  }

  return null;
}

function analyzeText(text, media) {
  const lines = text.split('\n');
  const found = [];
  const foundLines = {};
  for (let i = 0; i < lines.length; i++) {
    const h = parseSectionLine(lines[i]);
    if (h) {
      found.push(h.id);
      (foundLines[h.id] = foundLines[h.id] || []).push(i);
    }
  }
  const anyRef = found.some(id => SIX_ORDER.slice(0, 4).includes(id));
  const anyBase = found.includes('integrated_multimodal_description');
  let mode = 'none';
  if (anyRef) mode = 'ref';
  else if (anyBase) mode = 'base';
  const order = mode === 'ref' ? SIX_ORDER : (mode === 'base' ? BASE_ORDER : []);

  const states = [];
  let maxSeen = -1;
  for (const id of order) {
    const cnt = (foundLines[id] || []).length;
    const canonical = order.indexOf(id);
    let stateName = 'miss';
    if (cnt > 0) stateName = canonical < maxSeen ? 'order' : 'ok';
    if (cnt > 0 && canonical > maxSeen) maxSeen = canonical;
    states.push({ id, present: cnt > 0, count: cnt, state: stateName });
  }

  const warnings = [];
  if (mode !== 'none') {
    const missing = states.filter(s => !s.present).map(s => s.id);
    const outOfOrder = [];
    let seenMax = -1;
    for (const id of order) {
      if (!(foundLines[id] && foundLines[id].length)) continue;
      const idx = order.indexOf(id);
      if (idx < seenMax) outOfOrder.push(id);
      else seenMax = idx;
    }
    if (outOfOrder.length) {
      const ordered = order.filter(id => foundLines[id] && foundLines[id].length);
      warnings.push({ level: 'warn', kind: 'structure', text: '段落顺序不正确：应为 ' + ordered.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b)).join(' → ') });
    }
    if (missing.length) {
      warnings.push({ level: 'warn', kind: 'structure', text: (mode === 'ref' ? '六段式' : '基础三字段') + '还缺少：' + missing.join('、') });
    }
    const dups = order.filter(id => (foundLines[id] || []).length > 1);
    if (dups.length) warnings.push({ level: 'warn', kind: 'structure', text: '段落标题重复出现：' + dups.join('、') });
    if (mode === 'ref' && anyBase) warnings.push({ level: 'warn', kind: 'structure', text: '检测到 integrated_multimodal_description：基础模式字段与 Ref2VA 六段式不要混用' });
    if (foundLines.summary && foundLines.summary.length) {
      const si = foundLines.summary[0];
      const sHead = parseSectionLine(lines[si]);
      const inline = sHead ? sHead.rest.trim() : '';
      let body = inline;
      if (!body) {
        for (let k = si + 1; k < lines.length; k++) {
          if (parseSectionLine(lines[k])) break;
          if (lines[k].trim()) { body = lines[k].trim(); break; }
        }
      }
      if (body && !/^\[[^\]]+\]/.test(body)) {
        warnings.push({ level: 'warn', kind: 'structure', text: 'summary 缺少任务类型前缀：在开头写 [reference generation] 这类方括号前缀' });
      }
    }
  }

  // tag references vs the reference slots mirrored from the H3 node
  const real = media.filter(m => !m.unpaired);
  const unpaired = media.filter(m => m.unpaired);
  const refs = { Picture: {}, Video: {}, Audio: {} };
  const refRe = /<(Picture|Video|Audio)\s+(\d+)>/g;
  let rm;
  while ((rm = refRe.exec(text))) {
    const k = rm[1];
    refs[k][rm[2]] = (refs[k][rm[2]] || 0) + 1;
  }
  const missingMedia = [];
  for (const k of ['Picture', 'Video', 'Audio']) {
    const kind = k.toLowerCase();
    for (const n of Object.keys(refs[k]).map(Number).sort((a, b) => a - b)) {
      if (!findMedia(real, kind, n)) missingMedia.push(tagTextFor(kind, n));
    }
  }
  if (missingMedia.length) {
    warnings.push({ level: 'warn', kind: 'media-missing', text: '正文引用了 ' + missingMedia.join('、') + '，但下游参考转视频节点没有接入对应编号的素材（接入后这里会自动对上；不影响节点输出）' });
  }
  const unusedMedia = real
    .slice().sort((a, b) => (KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)) || (a.n - b.n))
    .filter(m => countTagUsage(text, KIND_TAG[m.kind], m.n) === 0)
    .map(m => tagTextFor(m.kind, m.n));
  if (unusedMedia.length) {
    warnings.push({ level: 'warn', kind: 'media-unused', text: '参考转视频节点已接入但正文还没引用：' + unusedMedia.join('、') });
  }
  if (unpaired.length) {
    warnings.push({ level: 'warn', kind: 'media-unpaired', text: '音轨槽位 ' + unpaired.map(m => m.inputName || m.name).join('、') + ' 没有同号视频配对，H3 不会使用这条音轨' });
  }

  const counts = {
    subject: { tags: (text.match(/<Subject\s+\d+>/gi) || []).length, max: maxTagNumber(text, 'Subject') },
    picture: { tags: (text.match(/<Picture\s+\d+>/gi) || []).length, max: maxTagNumber(text, 'Picture') },
    video: { tags: (text.match(/<Video\s+\d+>/gi) || []).length, max: maxTagNumber(text, 'Video') },
    audio: { tags: (text.match(/<Audio\s+\d+>/gi) || []).length, max: maxTagNumber(text, 'Audio') },
    speakers: { tags: (text.match(/\(S\d+(?:,S\d+)*\)/g) || []).length, max: maxSpeakerNumber(text) },
    shots: { tags: (text.match(/\[Shot\s*\d+\]/gi) || []).length, max: maxShotNumber(text) }
  };

  return { mode, order, states, warnings, counts, hasText: text.trim().length > 0 };
}

/* ---------- caret guidance: explain fixed H3 terms in the editor ---------- */
function retentionText(value, preferAudio) {
  const info = RETENTION_LOOKUP[value] || {};
  const audioFirst = preferAudio === true || (preferAudio == null && !info.visual);
  if (audioFirst && info.audio) return info.audio + '（音频保留标记，可选：' + RET_VALUES_AUD.join(' / ') + '）';
  if (!audioFirst && info.visual) return info.visual + '（视觉保留标记，可选：' + RET_VALUES_VIS.join(' / ') + '）';
  return [info.visual ? '视觉：' + info.visual : '', info.audio ? '音频：' + info.audio : ''].filter(Boolean).join('；');
}

function retentionMarkerOfLine(line) {
  const t = String(line || '').trim();
  if (!/^<(?:Subject|Picture|Video|Audio)\s+\d+>/i.test(t)) return null;
  let m = /^<(?:Subject|Picture|Video|Audio)\s+\d+>[^\n]*?[（(]\s*([a-z_]+)\s*[)）]/.exec(t);
  if (m && RETENTION_LOOKUP[m[1]]) return m[1];
  m = /^<(?:Subject|Picture|Video|Audio)\s+\d+>[^\n]*?[:：]\s*([a-z_]+)\b/.exec(t);
  if (m && RETENTION_LOOKUP[m[1]]) return m[1];
  return null;
}

// Describe the fixed H3 vocabulary at the caret (pasted text included) so users
// can discover what a recognised-but-unknown term means without leaving the editor.
// pos == null -> treat as end of text.
function describeCaret(text, pos) {
  const src = String(text || '');
  const p = Math.max(0, Math.min(src.length, pos == null ? src.length : pos));
  const lineStart = p > 0 ? src.lastIndexOf('\n', p - 1) + 1 : 0;
  let lineEnd = src.indexOf('\n', p);
  if (lineEnd < 0) lineEnd = src.length;
  const line = src.slice(lineStart, lineEnd);
  const col = p - lineStart;
  const trimmed = line.trim();
  const sec = sectionAtPos(src, p);

  // section heading line (only while the caret is on the heading part, not on inline summary text)
  const head = parseSectionLine(line);
  if (head && col <= line.length - head.rest.length) {
    const def = SECTION_MAP[head.id];
    if (def) return { key: 'head:' + head.id, group: 'sections', title: head.id + ':', text: def.hint + ' · 行首输入段名前缀（如 sub）可补全' };
  }

  // named tag / dialog token
  const tagRe = /<(Subject|Picture|Video|Audio)\s+(\d+)>|<d>|<\/d>|<scenetrans>|<cutoff>/gi;
  const inRetSection = sec === 'retention_analysis';
  let tm;
  while ((tm = tagRe.exec(line))) {
    const a = tm.index, b = a + tm[0].length;
    if (col < a || col > b) continue;
    const tok = tm[0];
    if (tm[1]) {
      const kind = tm[1].toLowerCase();
      const n = parseInt(tm[2], 10);
      const retSuffix = inRetSection ? ' · 这一行在 retention_analysis：标签后输入 : 或 （ 可选择保留标记' : '';
      if (kind === 'subject') return { key: 'tag:subject', group: 'tags', title: '<Subject ' + n + '>', text: '可复用主体：先在 subject_definitions 里写一行 <Subject ' + n + '> 描述来定义，正文用 <Subject ' + n + '> 指代；输入 < 或 @ 可补全' + retSuffix };
      if (kind === 'picture') return { key: 'tag:picture', group: 'tags', title: '<Picture ' + n + '>', text: '参考图片：对应参考转视频节点第 ' + n + ' 个图片槽位（ref_image_' + (n - 1) + '）；输入 < 或 @ 可补全' + retSuffix };
      if (kind === 'video') return { key: 'tag:video', group: 'tags', title: '<Video ' + n + '>', text: '参考视频：对应参考转视频节点第 ' + n + ' 个视频槽位（ref_video_' + (n - 1) + '）；输入 < 或 @ 可补全' + retSuffix };
      return { key: 'tag:audio', group: 'tags', title: '<Audio ' + n + '>', text: '参考音频：先按与视频配对的音轨编号，再排独立音频；输入 < 或 @ 可补全' + retSuffix };
    }
    if (tok === '<d>') return { key: 'tag:d', group: 'tags', title: '<d>…</d>', text: '对白 / 歌词：<d> 内先写语言标签（[Chinese] / [English]），再写逐字台词；说话人、语气写在 <d> 外面' };
    if (tok === '</d>') return { key: 'tag:/d', group: 'tags', title: '…</d>', text: '对白 / 歌词结束标签，和 <d> 成对出现' };
    if (tok === '<scenetrans>') return { key: 'tag:scenetrans', group: 'tags', title: '<scenetrans>', text: '一句台词跨越切镜时，在切口处标记' };
    return { key: 'tag:cutoff', group: 'tags', title: '<cutoff>', text: '台词被片尾截断时标记' };
  }

  // task type inside square brackets
  const lb = line.lastIndexOf('[', Math.max(0, col - 1));
  const rb = line.indexOf(']', col);
  if (lb >= 0 && (rb < 0 || col <= rb)) {
    const inner = line.slice(lb + 1, rb < 0 ? line.length : rb);
    let off = lb + 1;
    for (const part of inner.split('+')) {
      const val = part.trim();
      const lead = part.indexOf(val);
      const a = off + (lead < 0 ? 0 : lead), b = a + val.length;
      if (TASK_LOOKUP[val] && col >= a && col <= b) {
        return { key: 'task:' + val, group: 'tasks', title: '[' + val + ']', text: TASK_LOOKUP[val] + '（任务类型写在 summary 开头的方括号里，可用 + 组合多个）' };
      }
      off += part.length + 1;
    }
  }

  // speaker / shot / timestamp tokens
  let mm;
  const spRe = /\(S\d+(?:,S\d+)*\)/g;
  while ((mm = spRe.exec(line))) {
    if (col >= mm.index && col <= mm.index + mm[0].length) {
      return { key: 'speaker', group: 'tags', title: mm[0], text: '说话人编号：按首次开口顺序分配，同一人全片复用；多人同时发声写 (S1,S2)' };
    }
  }
  const shRe = /\[Shot\s*\d+\]/gi;
  while ((mm = shRe.exec(line))) {
    if (col >= mm.index && col <= mm.index + mm[0].length) {
      return { key: 'shot', group: 'tags', title: '[Shot N]', text: '镜头标记：写在 detailed_description 每个镜头开头，按播放顺序递增；后面可跟上 At 00:00.000 标切镜时间' };
    }
  }
  const atRe = /At \d{2}:\d{2}\.\d{3}/g;
  while ((mm = atRe.exec(line))) {
    if (col >= mm.index && col <= mm.index + mm[0].length) {
      return { key: 'at', group: 'tags', title: 'At 00:00.000', text: '切镜时间戳：接在 [Shot N] 后面，格式为 分:秒.毫秒' };
    }
  }

  // retention marker word under the caret (e.g. attribute_transfer / fully_copy)
  const marker = retentionMarkerOfLine(line);
  if (marker) {
    const isAud = /^<Audio\s+\d+>/i.test(trimmed);
    const wRe = /[A-Za-z_]+/g;
    let wm;
    while ((wm = wRe.exec(line))) {
      if (col >= wm.index && col <= wm.index + wm[0].length && wm[0].toLowerCase() === marker) {
        return { key: 'ret:' + marker + ':' + (isAud ? 'a' : 'v'), group: isAud ? 'ret-audio' : 'ret-visual', title: marker, text: retentionText(marker, isAud) };
      }
    }
  }

  // retention line without a marker yet, or general retention line explanation
  if (/^<(?:Subject|Picture|Video|Audio)\s+\d+>/i.test(trimmed) && (inRetSection || marker)) {
    const isAud = /^<Audio\s+\d+>/i.test(trimmed);
    if (marker) {
      return { key: 'retline:' + marker + ':' + (isAud ? 'a' : 'v'), group: isAud ? 'ret-audio' : 'ret-visual', title: marker, text: retentionText(marker, isAud) };
    }
    if (isAud) return { key: 'retformat:a', group: 'ret-audio', title: '保留关系行', text: '在 <Audio n> 后面输入 : 或 （ 会弹出音频保留标记：fully_copy / partially_copy / reference / weak_reference' };
    return { key: 'retformat:v', group: 'ret-visual', title: '保留关系行', text: '在标签后面输入 : 或 （ 会弹出视觉保留标记：fully_preserved / partially_preserved / attribute_transfer / weak_reference' };
  }

  // blank line inside a known section: remind what this section expects
  if (!trimmed && sec) {
    const def = SECTION_MAP[sec];
    if (def) return {
      key: 'sec:' + sec, group: sec === 'retention_analysis' ? 'ret-visual' : 'sections', title: sec + ':',
      text: def.hint + (sec === 'retention_analysis' ? ' · 写法：<Subject 1>: fully_preserved - 说明，或 <Subject 1>（attribute_transfer）：说明' : '')
    };
  }

  return null;
}

/* =====================================================================
 * 3. Styles (self-contained dark editor panel, injected once)
 * ===================================================================== */
const STYLE_ID = 'h3pi-style';
const H3_CSS = `
.h3pi-host{width:100%;height:100%}
.h3pi-app{
  --bg:#0f1219;--panel:#141821;--panel-2:#181d28;--panel-3:#1f2533;
  --border:#262d3b;--border-2:#364052;--text:#e9edf5;--text-2:#b8c1d2;
  --muted:#8b95a9;--faint:#657086;--accent:#7c9cff;--accent-2:#56d4c6;
  --amber:#f4b860;--pink:#f48fb1;--green:#67d391;--red:#ff7d7d;--violet:#c39bff;
  --mono:Consolas,"Cascadia Code","SFMono-Regular","Microsoft YaHei",monospace;
  --sans:"Segoe UI","PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif;
  position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;
  box-sizing:border-box;background:var(--panel);color:var(--text);font-family:var(--sans);font-size:12.5px;line-height:1.5;
  border:1px solid var(--border);border-radius:8px;text-align:left;-webkit-font-smoothing:antialiased;
}
.h3pi-app *{box-sizing:border-box}
.h3pi-app button{font-family:inherit;margin:0}

/* header toolbar: level-1 skeleton controls (H1) + secondary tools */
.h3pi-toolbar{flex:none;display:flex;flex-direction:column;gap:5px;padding:6px 9px;border-bottom:1px solid var(--border);background:var(--panel-2)}
.h3pi-head-main{display:flex;align-items:center;gap:8px;min-width:0}
.h3pi-skel-group{display:inline-flex;align-items:center;gap:5px;padding:3px;border:1px solid var(--border);border-radius:11px;background:rgba(0,0,0,.22)}
.h3pi-skel-btn{display:inline-flex;align-items:center;justify-content:center;height:33px;padding:0 13px;border-radius:8px;border:1px solid transparent;
  background:transparent;color:var(--text-2);font-family:var(--sans);font-size:15px;font-weight:650;letter-spacing:.01em;line-height:1;cursor:pointer;
  white-space:nowrap;user-select:none;transition:background .12s,border-color .12s,color .12s}
.h3pi-skel-btn:hover{background:var(--panel-3);color:var(--text)}
.h3pi-skel-btn:active{transform:translateY(1px)}
.h3pi-skel-btn:focus-visible{outline:2px solid rgba(124,156,255,.55);outline-offset:1px}
.h3pi-skel-btn.primary{background:linear-gradient(180deg,#34436e,#28355a);border-color:#475b93;color:#eef2ff}
.h3pi-skel-btn.primary:hover{background:linear-gradient(180deg,#3c4d7f,#2c3a64);border-color:#5b71b0}
.h3pi-skel-btn .h3pi-chev{display:inline-flex;margin-left:3px;color:var(--faint);transition:transform .14s}
.h3pi-skel-btn .h3pi-chev svg{width:12px;height:12px}
.h3pi-skel-btn[aria-expanded="true"]{background:#1b2233;border-color:#3f4c6b;color:var(--text)}
.h3pi-skel-btn[aria-expanded="true"] .h3pi-chev{transform:rotate(90deg);color:var(--text-2)}
.h3pi-head-actions{display:flex;align-items:center;gap:4px;margin-left:auto}
.h3pi-head-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.h3pi-group{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}
.h3pi-sp{flex:1 1 auto}
.h3pi-btn{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px;border-radius:7px;border:1px solid var(--border-2);
  background:var(--panel-3);color:var(--text-2);font-size:12px;line-height:1;cursor:pointer;white-space:nowrap;user-select:none;
  transition:background .12s,border-color .12s,color .12s}
.h3pi-btn:hover{background:#262d3e;border-color:#48546c;color:var(--text)}
.h3pi-btn:active{transform:translateY(1px)}
.h3pi-btn:focus-visible{outline:2px solid rgba(124,156,255,.55);outline-offset:1px}
.h3pi-btn.primary{background:linear-gradient(180deg,#34436e,#28355a);border-color:#475b93;color:#eef2ff}
.h3pi-btn.primary:hover{background:linear-gradient(180deg,#3c4d7f,#2c3a64);border-color:#5b71b0}
.h3pi-btn.ghost{background:transparent;border-color:transparent;color:var(--muted)}
.h3pi-btn.ghost:hover{background:var(--panel-3);border-color:var(--border);color:var(--text)}
.h3pi-btn.toggle{padding:0 6px 0 9px;color:var(--text-2)}
.h3pi-btn.toggle .h3pi-chev{display:inline-flex;color:var(--faint);transition:transform .14s}
.h3pi-btn.toggle .h3pi-chev svg{width:11px;height:11px}
.h3pi-btn.toggle[aria-expanded="true"]{background:#1b2233;border-color:#3f4c6b;color:var(--text)}
.h3pi-btn.toggle[aria-expanded="true"] .h3pi-chev{transform:rotate(90deg);color:var(--text-2)}
.h3pi-btn.armed{background:rgba(255,125,125,.14);border-color:rgba(255,125,125,.55);color:#ffc7c7}
.h3pi-pill{font-family:var(--mono);font-size:10px;line-height:15px;padding:0 5px;border-radius:999px;border:1px solid var(--border);color:var(--muted);background:rgba(0,0,0,.2);white-space:nowrap}
.h3pi-pill.ok{color:var(--green);border-color:rgba(103,211,145,.35);background:rgba(103,211,145,.08)}
.h3pi-pill.warn{color:var(--amber);border-color:rgba(244,184,96,.35);background:rgba(244,184,96,.08)}
.h3pi-pill.ref{color:#9fd8ff;border-color:rgba(111,201,255,.32);background:rgba(111,201,255,.08)}
.h3pi-pill.base{color:#d8b4ff;border-color:rgba(195,155,255,.32);background:rgba(195,155,255,.08)}

/* editor */
/* editor: the textarea owns the opaque dark surface (#0c0f15), the visible text
   AND the token tint bands. The bands are painted as an SVG background-image on
   the textarea itself (generated from the measured token rects, see paintHighlights),
   so nothing has to stack above the native textarea and nothing can drop out from
   under the text (the old sibling backdrop flickered / could be hidden entirely when
   a browser painted the native textarea above positioned siblings).
   The .h3pi-backdrop node is now a hidden, identical-layout measuring layer only. */
.h3pi-editor-wrap{position:relative;flex:1 1 240px;min-height:150px;background:#0c0f15;overflow:hidden}
.h3pi-backdrop,.h3pi-input{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:9px 12px;
  font-family:var(--mono);font-size:13px;line-height:1.66;font-weight:400;letter-spacing:0;tab-size:4;
  white-space:pre-wrap;overflow-wrap:break-word;word-break:break-word;border:0;outline:0;box-sizing:border-box;overflow-y:scroll;overflow-x:hidden}
.h3pi-backdrop{visibility:hidden;pointer-events:none;user-select:none;z-index:0;background:transparent;color:transparent}
.h3pi-backdrop code{font:inherit;display:block;min-height:100%}
.h3pi-input{z-index:1;resize:none;background-color:#0c0f15;background-repeat:no-repeat;background-position:0 0;color:#e6ebf5;caret-color:#f7f9ff}
.h3pi-input::placeholder{color:#5b6679;opacity:1}
.h3pi-input::selection{background:rgba(124,156,255,.34);color:#fff}
.h3pi-editor-wrap:focus-within{box-shadow:inset 0 0 0 1px rgba(124,156,255,.22)}
.h3pi-input::-webkit-scrollbar,.h3pi-backdrop::-webkit-scrollbar{width:10px;height:10px}
.h3pi-input::-webkit-scrollbar-track,.h3pi-backdrop::-webkit-scrollbar-track{background:transparent}
.h3pi-input::-webkit-scrollbar-thumb{background:#384153;border-radius:8px;border:2px solid #0c0f15;background-clip:padding-box}
.h3pi-input::-webkit-scrollbar-thumb:hover{background:#4a5670;border:2px solid #0c0f15;background-clip:padding-box}
.h3pi-backdrop::-webkit-scrollbar-thumb{background:transparent}

/* panels */
.h3pi-panel{flex:none;display:flex;flex-direction:column;min-height:0;border-top:1px solid var(--border);background:rgba(0,0,0,.13)}
.h3pi-app[data-media="closed"] .h3pi-media{display:none}
.h3pi-app[data-structure="closed"] .h3pi-struct{display:none}
.h3pi-app[data-guide="closed"] .h3pi-guide[data-panel="guide"]{display:none}
.h3pi-panel-head{flex:none;display:flex;align-items:center;gap:7px;padding:7px 10px 5px;min-width:0;flex-wrap:wrap}
.h3pi-panel-title{display:inline-flex;align-items:center;gap:5px;font-size:13.5px;font-weight:650;color:var(--text);white-space:nowrap}
.h3pi-panel-title svg{width:14px;height:14px;color:var(--muted)}
.h3pi-note{font-size:10.5px;color:var(--faint);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.h3pi-counters{display:flex;gap:5px;align-items:center;margin-left:auto}
.h3pi-counter{display:inline-flex;align-items:center;gap:4px;padding:1px 6px;border-radius:999px;border:1px solid var(--border);background:rgba(255,255,255,.03);font-family:var(--mono);font-size:10.5px;color:var(--muted);white-space:nowrap}
.h3pi-counter i{width:6px;height:6px;border-radius:50%;display:inline-block}
.h3pi-counter.pic i{background:#6fc9ff}
.h3pi-counter.vid i{background:#c9a0ff}
.h3pi-counter.aud i{background:#7fe0a0}
.h3pi-counter b{font-weight:600;color:var(--text-2)}
.h3pi-counter em{font-style:normal;color:var(--muted)}
.h3pi-counter.full b{color:var(--amber)}

/* media panel (fixed slots mirroring the downstream H3 Reference-to-Video node) */
.h3pi-counter.trk i{background:#ffb86b}
.h3pi-media-body{flex:none;display:flex;flex-direction:column;gap:4px;padding:2px 8px 4px;min-height:108px}
.h3pi-lane{display:flex;gap:6px;align-items:stretch;min-width:0}
.h3pi-lane-label{flex:none;width:32px;display:flex;align-items:center;justify-content:flex-end;font-size:10.5px;color:var(--faint);white-space:nowrap}
.h3pi-slotgrp{display:grid;gap:3px;flex:1 1 0;min-width:0}
.h3pi-slotgrp + .h3pi-slotgrp{padding-left:6px;border-left:1px solid #222a38}
.h3pi-slot{position:relative;height:48px;border-radius:8px;overflow:hidden;border:1px solid var(--border);background:rgba(255,255,255,.025);user-select:none;
  display:flex;align-items:center;justify-content:center;color:var(--muted)}
.h3pi-slot.is-empty{border-style:dashed;border-color:#2b3344;background:rgba(255,255,255,.012);color:#465269;flex-direction:column;gap:2px;cursor:default}
.h3pi-slot.is-empty svg{width:13px;height:13px;opacity:.75}
.h3pi-slot-idx{font-family:var(--mono);font-size:9px;line-height:1;color:#566178}
.h3pi-slot.is-filled{cursor:grab;background:#0c0f15;touch-action:none}
.h3pi-slot.is-filled:hover{border-color:#4a5772}
.h3pi-slot.is-filled.is-used{border-color:rgba(103,211,145,.5)}
.h3pi-slot.is-filled.is-dragging{opacity:.4;cursor:grabbing}
.h3pi-slot-thumb{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--muted)}
.h3pi-slot-thumb img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
.h3pi-slot-thumb>svg{width:20px;height:20px}
.h3pi-slot.k-picture .h3pi-slot-thumb{color:#6fc9ff;background:rgba(111,201,255,.07)}
.h3pi-slot.k-video .h3pi-slot-thumb{color:#c9a0ff;background:rgba(201,160,255,.08)}
.h3pi-slot.k-audioTrack .h3pi-slot-thumb{color:#ffb86b;background:rgba(255,184,107,.08)}
.h3pi-slot.k-audio .h3pi-slot-thumb{color:#7fe0a0;background:rgba(127,224,160,.08)}
.h3pi-slot.k-unpaired .h3pi-slot-thumb{color:var(--amber);background:rgba(244,184,96,.07)}
.h3pi-slot-tag{position:absolute;left:0;right:0;bottom:0;height:16px;line-height:16px;text-align:center;font-family:var(--mono);font-size:9px;font-weight:600;
  color:#dbe4f5;background:rgba(5,7,11,.8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 2px;pointer-events:none}
.h3pi-slot.k-picture .h3pi-slot-tag{color:#9fd8ff}
.h3pi-slot.k-video .h3pi-slot-tag{color:#d6b8ff}
.h3pi-slot.k-audioTrack .h3pi-slot-tag{color:#ffd0a0}
.h3pi-slot.k-audio .h3pi-slot-tag{color:#9cebb8}
.h3pi-slot.k-unpaired .h3pi-slot-tag{color:#ffd08a}
.h3pi-slot-x{position:absolute;top:2px;right:2px;z-index:3;min-width:17px;height:17px;padding:0;display:inline-flex;align-items:center;justify-content:center;
  border:1px solid rgba(255,125,125,.55);border-radius:5px;background:rgba(24,10,12,.82);color:#ff9d9d;font-size:10px;line-height:1;cursor:pointer}
.h3pi-slot-x .btn-label{pointer-events:none;line-height:1}
.h3pi-slot-x:hover{background:rgba(224,93,93,.92);border-color:#ffb3b3;color:#fff}
.h3pi-slot-x.armed{background:#e05d5d;border-color:#ffb3b3;color:#fff;padding:0 4px;font-size:9px}
.h3pi-slot-used{position:absolute;top:3px;left:3px;z-index:2;width:7px;height:7px;border-radius:50%;background:transparent;box-shadow:0 0 0 1px transparent;pointer-events:none}
.h3pi-slot.is-used .h3pi-slot-used{background:var(--green);box-shadow:0 0 0 2px rgba(5,7,11,.65)}
.h3pi-slot.drop-before{box-shadow:inset 3px 0 0 0 var(--accent)}
.h3pi-slot.drop-after{box-shadow:inset -3px 0 0 0 var(--accent)}
.h3pi-media-hint{flex:none;padding:0 10px 7px;font-size:10.5px;line-height:1.45;color:var(--faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.h3pi-media-hint[hidden]{display:none}
.h3pi-media-unlinked{display:flex;align-items:flex-start;gap:8px;margin:1px 8px 8px;padding:8px 10px;border:1px dashed #3a4458;border-radius:9px;background:rgba(255,255,255,.014);color:var(--muted);font-size:11px;line-height:1.6}
.h3pi-media-unlinked svg{flex:none;width:15px;height:15px;margin-top:2px;color:var(--accent)}
.h3pi-media-unlinked b{display:block;color:var(--text-2);font-weight:600;margin-bottom:1px}
.h3pi-media-unlinked[hidden]{display:none}

/* structure panel */
.h3pi-mode-badge{font-size:10.5px;padding:1px 7px;border-radius:999px;border:1px solid var(--border);color:var(--muted);white-space:nowrap;background:rgba(255,255,255,.03)}
.h3pi-mode-badge.ref{color:#9fd8ff;border-color:rgba(111,201,255,.35);background:rgba(111,201,255,.08)}
.h3pi-mode-badge.base{color:#d8b4ff;border-color:rgba(195,155,255,.35);background:rgba(195,155,255,.08)}
/* Fixed height on purpose: the panel content changes while typing (hint -> checklist ->
   warnings -> stats) and must never resize the editor above it. */
.h3pi-struct-body{height:120px;overflow-y:auto;padding:0 10px 6px;display:flex;flex-direction:column;gap:3px}
.h3pi-struct-body::-webkit-scrollbar{width:8px}
.h3pi-struct-body::-webkit-scrollbar-thumb{background:#333c4e;border-radius:8px}
.h3pi-checklist{display:flex;flex-direction:column;gap:1px}
.h3pi-struct-empty{font-size:11.5px;color:var(--muted);line-height:1.6;padding:3px 0 2px}
.h3pi-chk-row{display:flex;align-items:center;gap:6px;padding:2px 0;font-size:11.5px;line-height:1.45;min-width:0}
.h3pi-chk-ico{flex:none;width:13px;height:13px;display:inline-flex;align-items:center;justify-content:center;color:var(--faint)}
.h3pi-chk-ico svg{width:12px;height:12px}
.h3pi-chk-row.ok .h3pi-chk-ico{color:var(--green)}
.h3pi-chk-row.order .h3pi-chk-ico{color:var(--amber)}
.h3pi-chk-code{flex:none;font-family:var(--mono);font-size:11.5px;color:var(--text-2);white-space:nowrap}
.h3pi-chk-row.ok .h3pi-chk-code{color:var(--text)}
.h3pi-chk-row.miss .h3pi-chk-code{color:var(--faint)}
.h3pi-chk-row.order .h3pi-chk-code{color:var(--amber)}
.h3pi-chk-hint{flex:1 1 auto;min-width:0;font-size:10.5px;color:var(--faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.h3pi-chk-state{flex:none;font-size:10px;color:var(--faint);white-space:nowrap}
.h3pi-chk-row.ok .h3pi-chk-state{color:var(--green)}
.h3pi-chk-row.order .h3pi-chk-state{color:var(--amber)}
.h3pi-warnings{display:flex;flex-direction:column;gap:3px}
.h3pi-warn-row{display:flex;gap:6px;align-items:flex-start;font-size:11px;line-height:1.5;padding:4px 7px;border-radius:7px;border:1px solid transparent}
.h3pi-warn-row .h3pi-warn-ic{flex:none;display:inline-flex;margin-top:1px}
.h3pi-warn-row .h3pi-warn-ic svg{width:11px;height:11px}
.h3pi-warn-row.warn{color:#ffd7a3;background:rgba(244,184,96,.07);border-color:rgba(244,184,96,.18)}
.h3pi-warn-row.bad{color:#ffb9b9;background:rgba(255,125,125,.07);border-color:rgba(255,125,125,.2)}
.h3pi-warn-row.ok{color:#a8e5bf;background:rgba(103,211,145,.07);border-color:rgba(103,211,145,.18)}
.h3pi-stats{display:flex;flex-wrap:wrap;gap:4px;padding-top:1px}
.h3pi-stat{font-family:var(--mono);font-size:10px;color:var(--muted);border:1px solid var(--border);background:rgba(255,255,255,.02);padding:1px 6px;border-radius:5px;white-space:nowrap}
.h3pi-stat b{color:var(--text-2);font-weight:600}
.h3pi-stat.zero{opacity:.5}

/* footer */
.h3pi-foot{flex:none;display:flex;align-items:center;gap:6px;padding:5px 10px;border-top:1px solid var(--border);background:rgba(0,0,0,.16);font-size:10.5px;color:var(--faint);white-space:nowrap;overflow:hidden}
.h3pi-foot .h3pi-foot-right{margin-left:auto;overflow:hidden;text-overflow:ellipsis;min-width:0}

/* caret guidance bar + glossary panel */
.h3pi-tip{flex:none;display:flex;align-items:center;gap:6px;padding:3px 10px;border-top:1px solid var(--border);background:rgba(124,156,255,.035);font-size:10.5px;line-height:1.5;color:var(--faint);min-height:24px;white-space:nowrap;overflow:hidden}
.h3pi-tip>svg{flex:none;width:12px;height:12px;color:var(--faint)}
.h3pi-tip.has-term{background:rgba(124,156,255,.085);color:var(--text-2)}
.h3pi-tip.has-term>svg{color:var(--accent)}
.h3pi-tip b{flex:none;font-family:var(--mono);font-size:10.5px;font-weight:600;color:#ffd28a}
.h3pi-tip b[hidden]{display:none}
.h3pi-tip-text{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.h3pi-tip-more{flex:none;height:20px;padding:0 7px;border:1px solid var(--border);border-radius:5px;background:rgba(255,255,255,.03);color:var(--muted);font-size:10px;cursor:pointer;line-height:1}
.h3pi-tip-more:hover{color:var(--text);border-color:var(--border-2);background:var(--panel-3)}
.h3pi-tip + .h3pi-panel{border-top:0}
.h3pi-guide{position:absolute;left:6px;right:6px;top:40px;z-index:30;display:flex;flex-direction:column;max-height:calc(100% - 90px);border:1px solid var(--border-2);border-radius:10px;background:rgba(20,24,34,.985);box-shadow:0 14px 34px rgba(0,0,0,.55);overflow:hidden}
.h3pi-guide .h3pi-panel-head{padding:6px 10px 5px;background:var(--panel-2);border-bottom:1px solid var(--border)}
.h3pi-guide-close{margin-left:auto;flex:none;height:22px;padding:0 8px;border:1px solid var(--border);border-radius:5px;background:transparent;color:var(--muted);font-size:11px;cursor:pointer}
.h3pi-guide-close:hover{color:var(--text);border-color:var(--border-2);background:var(--panel-3)}
.h3pi-guide-body{flex:1 1 auto;max-height:320px;overflow-y:auto;padding:4px 10px 8px;display:flex;flex-direction:column;gap:8px}
.h3pi-guide-body::-webkit-scrollbar{width:8px}
.h3pi-guide-body::-webkit-scrollbar-thumb{background:#333c4e;border-radius:8px}

/* official example templates popover (anchored under the toolbar) */
.h3pi-examples{position:absolute;left:6px;right:6px;top:74px;z-index:40;display:flex;flex-direction:column;gap:4px;padding:6px;border:1px solid var(--border-2);border-radius:10px;background:rgba(20,24,34,.985);box-shadow:0 14px 34px rgba(0,0,0,.55)}
.h3pi-app[data-examples="closed"] .h3pi-examples{display:none}
.h3pi-examples-head{display:flex;align-items:baseline;gap:7px;padding:2px 4px 4px;min-width:0}
.h3pi-examples-head b{flex:none;font-size:12.5px;font-weight:650;color:var(--text);white-space:nowrap}
.h3pi-examples-head span{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10.5px;color:var(--faint)}
.h3pi-examples-list{display:flex;flex-direction:column;gap:4px;max-height:300px;overflow-y:auto;padding-right:1px}
.h3pi-examples-list::-webkit-scrollbar{width:8px}
.h3pi-examples-list::-webkit-scrollbar-thumb{background:#333c4e;border-radius:8px}
.h3pi-ex-row{display:flex;align-items:flex-start;gap:8px;width:100%;text-align:left;padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--panel-2);color:var(--text-2);cursor:pointer;font-family:var(--sans);min-width:0}
.h3pi-ex-row:hover{border-color:#48546c;background:#1b2231;color:var(--text)}
.h3pi-ex-row:focus-visible{outline:2px solid rgba(124,156,255,.55);outline-offset:1px}
.h3pi-ex-row.armed{border-color:rgba(255,125,125,.55);background:rgba(255,125,125,.1);color:#ffc7c7}
.h3pi-ex-row>svg{flex:none;width:15px;height:15px;margin-top:2px;color:var(--accent)}
.h3pi-ex-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}
.h3pi-ex-title{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12.5px;font-weight:600;line-height:1.3}
.h3pi-ex-title em{font-style:normal;font-family:var(--mono);font-size:10px;font-weight:500;line-height:16px;padding:0 5px;border-radius:999px;border:1px solid rgba(124,156,255,.32);color:#9fb6ff;background:rgba(124,156,255,.08);white-space:nowrap}
.h3pi-ex-desc{font-size:11px;line-height:1.45;color:var(--faint);white-space:normal}

/* generation parameters — first-level inline strip (always visible, no toggle) */
.h3pi-params{flex:none;display:flex;flex-direction:column;gap:5px;padding:6px 9px 7px;border-bottom:1px solid var(--border);background:rgba(0,0,0,.14)}
.h3pi-sec-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0}
.h3pi-sec-title{display:inline-flex;align-items:center;gap:5px;font-size:13.5px;font-weight:650;color:var(--text);white-space:nowrap}
.h3pi-sec-title svg{width:14px;height:14px;color:var(--accent)}
.h3pi-sec-note{font-size:10.5px;color:var(--faint);min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.h3pi-sec-badges{margin-left:auto;display:flex;align-items:center;gap:5px}
.h3pi-badge{display:inline-flex;align-items:center;height:21px;padding:0 7px;border-radius:6px;border:1px solid rgba(111,201,255,.3);background:rgba(111,201,255,.07);color:#9fd8ff;font-family:var(--mono);font-size:11px;line-height:1;white-space:nowrap}
.h3pi-badge.dim{color:var(--text-2);border-color:var(--border);background:rgba(255,255,255,.03)}
.h3pi-params-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;padding:6px 8px;border:1px solid var(--border);border-radius:9px;background:var(--panel-2);min-width:0}
.h3pi-fieldgroup{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;min-width:0}
.h3pi-field{display:inline-flex;align-items:center;gap:4px;min-width:0}
.h3pi-flabel{flex:none;font-size:11.5px;color:var(--muted);white-space:nowrap}
.h3pi-pselect,.h3pi-pnum{height:26px;border:1px solid var(--border-2);border-radius:6px;background:#0d1119;color:var(--text);
  font-family:var(--mono);font-size:12px;line-height:24px;padding:0 7px;outline:none;min-width:0}
.h3pi-pselect{padding-right:2px;flex:1 1 170px;min-width:150px;max-width:188px}
.h3pi-pselect:focus,.h3pi-pnum:focus{border-color:#4f66a8;box-shadow:0 0 0 1px rgba(124,156,255,.25)}
.h3pi-pnum{width:56px;text-align:right}
.h3pi-pnum-wrap{display:inline-flex;align-items:center;gap:3px;min-width:0}
.h3pi-pnum-wrap em{font-style:normal;font-size:10.5px;color:var(--faint);white-space:nowrap}
.h3pi-vsep{flex:none;width:1px;height:20px;background:var(--border);margin:0 1px}
.h3pi-gloss-group{display:flex;flex-direction:column;gap:1px}
.h3pi-gloss-head{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap;padding-bottom:1px}
.h3pi-gloss-head b{font-size:12px;font-weight:650;color:var(--text);white-space:nowrap}
.h3pi-gloss-note{font-size:10.5px;line-height:1.5;color:var(--faint)}
.h3pi-gloss-row{display:flex;align-items:baseline;gap:8px;width:100%;text-align:left;padding:2px 5px;border:0;border-radius:5px;background:transparent;color:var(--muted);font-family:var(--sans);font-size:11.5px;line-height:1.55;cursor:pointer}
.h3pi-gloss-row:hover{background:rgba(124,156,255,.1);color:var(--text-2)}
.h3pi-gloss-row code{flex:none;font-family:var(--mono);font-size:11px;color:#8fd6ff;white-space:nowrap}
.h3pi-gloss-row span{flex:1 1 auto;min-width:0}
/* camera reference table (bilingual) */
.h3pi-cam-table{display:flex;flex-direction:column;gap:1px;margin-top:2px}
.h3pi-cam-row{display:grid;grid-template-columns:1.35fr 1.05fr 1.25fr;gap:8px;align-items:baseline;width:100%;text-align:left;padding:3px 5px;border:0;border-radius:5px;background:transparent;color:var(--text-2);font-family:var(--sans);font-size:11px;line-height:1.5;cursor:pointer}
.h3pi-cam-row.head{font-size:10.5px;color:var(--faint);cursor:default;padding-bottom:2px;border-bottom:1px solid var(--border);border-radius:0}
.h3pi-cam-row:not(.head):hover{background:rgba(124,156,255,.1)}
.h3pi-cam-row .cam-en{display:flex;flex-wrap:wrap;align-items:baseline;gap:5px;min-width:0}
.h3pi-cam-row .cam-en code{font-family:var(--mono);font-size:10.5px;color:#8fd6ff;white-space:nowrap}
.h3pi-cam-row .cam-en em{font-style:normal;font-family:var(--mono);font-size:10px;color:#8fe3b0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.h3pi-cam-row .cam-zh{color:#e9edf5;font-size:11px}
.h3pi-cam-row .cam-desc{color:var(--faint);font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.h3pi-cam-sub{padding:7px 5px 2px;font-size:11px;font-weight:650;color:var(--text);border-top:1px dashed var(--border);margin-top:4px}
.h3pi-cam-rule{padding:4px 5px 0;font-size:10.5px;line-height:1.6;color:var(--faint)}

/* autocomplete menu (fixed to viewport, unscaled) */
/* fixed width: candidate lists change on every keystroke and must not make the popup jump/resize */
.h3pi-ac-menu{position:fixed;z-index:100000;width:392px;max-width:calc(100vw - 16px);max-height:330px;display:flex;flex-direction:column;
  background:rgba(23,27,36,.985);border:1px solid #3c465a;border-radius:11px;color:var(--text);
  box-shadow:0 20px 55px rgba(0,0,0,.58),inset 0 1px 0 rgba(255,255,255,.04);overflow:hidden;text-align:left;
  font-family:"Segoe UI","PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif;font-size:12.5px;line-height:1.5}
.h3pi-ac-menu[hidden]{display:none}
.h3pi-ac-menu .ac-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 11px 6px;border-bottom:1px solid rgba(255,255,255,.055);background:rgba(255,255,255,.02)}
.h3pi-ac-menu .ac-title{font-size:10px;letter-spacing:.1em;color:#56d4c6;font-weight:600;white-space:nowrap}
.h3pi-ac-menu .ac-head-hint{font-size:10px;color:#657086;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.h3pi-ac-menu .ac-list{overflow-y:auto;padding:4px 5px 3px;flex:1;min-height:0;overscroll-behavior:contain}
.h3pi-ac-menu .ac-list::-webkit-scrollbar{width:8px}
.h3pi-ac-menu .ac-list::-webkit-scrollbar-thumb{background:#343d50;border-radius:8px}
.h3pi-ac-menu .ac-group{padding:6px 8px 2px;font-size:9.5px;letter-spacing:.04em;color:#657086;user-select:none}
.h3pi-ac-menu .ac-group:first-child{padding-top:2px}
.h3pi-ac-menu .ac-item{display:flex;align-items:center;gap:8px;padding:4px 7px;border-radius:7px;cursor:pointer;min-height:32px}
.h3pi-ac-menu .ac-item.active{background:linear-gradient(90deg,rgba(124,156,255,.22),rgba(124,156,255,.055));box-shadow:inset 2px 0 0 #7c9cff}
.h3pi-ac-menu .ac-ico{flex:none;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;background:rgba(255,255,255,.045);color:#b8c1d2;overflow:hidden}
.h3pi-ac-menu .ac-ico svg{width:13px;height:13px}
.h3pi-ac-menu .ac-ico img{width:24px;height:24px;object-fit:cover;display:block}
.h3pi-ac-menu .ac-main{min-width:0;flex:1;display:flex;flex-direction:column;gap:0}
.h3pi-ac-menu .ac-label{font-family:Consolas,"Cascadia Code","Microsoft YaHei",monospace;font-size:12px;color:#e9edf5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.35}
.h3pi-ac-menu .ac-sub{font-size:10px;color:#8b95a9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.35}
.h3pi-ac-menu .ac-item.active .ac-label{color:#fff}
.h3pi-ac-menu .ac-item.active .ac-ico{background:rgba(124,156,255,.16);color:#cfd9ff}
.h3pi-ac-menu .ac-meta{flex:none;font-size:9.5px;color:#657086;white-space:nowrap;padding-left:4px}
.h3pi-ac-menu .ac-empty{padding:14px 11px;font-size:11px;line-height:1.65;color:#8b95a9}
.h3pi-ac-menu .ac-foot{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:5px 11px 6px;border-top:1px solid rgba(255,255,255,.055);background:rgba(0,0,0,.16);font-size:9.5px;color:#657086}
.h3pi-ac-menu .ac-foot kbd{font-family:Consolas,"Microsoft YaHei",monospace;font-size:9px;line-height:1;padding:2px 4px;border:1px solid #3c4659;border-bottom-width:2px;border-radius:4px;background:#1d2330;color:#b8c1d2}
.h3pi-ac-menu .ac-foot-note{margin-left:auto;color:#56d4c6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:56%}
/* smart-prediction popup (reuses .ac-menu rows) */
.h3pi-ac-menu.h3pi-pred{z-index:99999;width:472px;max-width:calc(100vw - 16px);max-height:360px;border-color:rgba(195,155,255,.35)}
.h3pi-ac-menu.h3pi-pred .ac-title{color:#d8b4ff}
.h3pi-pred-desc{flex:none;padding:4px 11px 5px;font-size:10px;line-height:1.55;color:#8b95a9;border-bottom:1px solid rgba(255,255,255,.045);background:rgba(195,155,255,.05)}
.h3pi-pred-ref{flex:none;margin-left:auto;height:20px;padding:0 8px;border:1px solid rgba(124,156,255,.45);border-radius:6px;background:rgba(124,156,255,.12);color:#cfd9ff;font-family:var(--sans);font-size:10px;cursor:pointer;white-space:nowrap}
.h3pi-pred-ref:hover{background:rgba(124,156,255,.24);color:#fff}
.h3pi-ac-menu.h3pi-pred .ac-item{min-height:34px;align-items:flex-start}
.h3pi-ac-menu.h3pi-pred .ac-item .ac-ico{margin-top:1px}
.h3pi-ac-menu.h3pi-pred .ac-item .ac-label{font-size:12px;color:#f1e6ff}
.h3pi-ac-menu.h3pi-pred .ac-sub{white-space:normal;overflow:visible;text-overflow:clip;line-height:1.45;padding-top:1px}
.h3pi-ac-menu.h3pi-pred .ac-foot-note{color:#c39bff;max-width:64%}
.h3pi-ac-menu.h3pi-pred .ac-group:first-child{padding-top:4px}

/* toasts */
.h3pi-toast-root{position:fixed;top:58px;right:16px;z-index:100001;display:flex;flex-direction:column;gap:7px;align-items:flex-end;pointer-events:none;
  font-family:"Segoe UI","PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif}
.h3pi-toast-root .toast{display:flex;align-items:flex-start;gap:8px;max-width:380px;padding:8px 11px;border-radius:10px;border:1px solid #3a4458;
  background:rgba(24,28,38,.97);color:#b8c1d2;font-size:11.5px;line-height:1.55;box-shadow:0 14px 36px rgba(0,0,0,.45);opacity:0;transform:translateY(-4px);
  transition:opacity .2s,transform .2s;text-align:left}
.h3pi-toast-root .toast.show{opacity:1;transform:none}
.h3pi-toast-root .toast-dot{flex:none;width:7px;height:7px;border-radius:50%;margin-top:5px;background:#7c9cff}
.h3pi-toast-root .toast.ok .toast-dot{background:#67d391}
.h3pi-toast-root .toast.warn .toast-dot{background:#f4b860}
.h3pi-toast-root .toast.warn{border-color:rgba(244,184,96,.35)}
.h3pi-toast-root .toast.error .toast-dot{background:#ff7d7d}
`;

function injectH3Style() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = H3_CSS;
  document.head.appendChild(style);
}

function ensureToastRoot() {
  let el = document.getElementById('h3pi-toast-root');
  if (!el) {
    el = document.createElement('div');
    el.id = 'h3pi-toast-root';
    el.className = 'h3pi-toast-root';
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  return el;
}

/* =====================================================================
 * 5. createH3Editor — per-node UI session
 * ===================================================================== */
// Generation-parameter previews (must match __init__.py / core ResolutionSelector
// and the stock H3 duration expression; pyRound mirrors Python's banker's rounding).
const P_ASPECT_FALLBACK = [
  '1:1 (Square)', '2:3 (Portrait Photo)', '3:2 (Photo)', '3:4 (Portrait Standard)',
  '4:3 (Standard)', '9:16 (Portrait Widescreen)', '16:9 (Widescreen)', '21:9 (Ultrawide)'
];
const P_RATIO_PAIRS = {
  '1:1 (Square)': [1, 1], '2:3 (Portrait Photo)': [2, 3], '3:2 (Photo)': [3, 2],
  '3:4 (Portrait Standard)': [3, 4], '4:3 (Standard)': [4, 3], '9:16 (Portrait Widescreen)': [9, 16],
  '16:9 (Widescreen)': [16, 9], '21:9 (Ultrawide)': [21, 9]
};
function pyRound(x) {
  const f = Math.floor(x), d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}
function computeResolution(aspect, megapixels, multiple) {
  const pair = P_RATIO_PAIRS[aspect] || [1, 1];
  // Match __init__.py exactly: max(0.01, float(megapixels)), max(8, int(multiple)).
  // Do not use `|| default` here: a saved workflow may legitimately contain 0,
  // which Python clamps to 0.01 MP / 8 px rather than replacing with 1 / 32.
  const mpNum = Number(megapixels);
  const multNum = Number(multiple);
  const mp = Math.max(0.01, Number.isFinite(mpNum) ? mpNum : 1);
  const mult = Math.max(8, Math.trunc(Number.isFinite(multNum) ? multNum : 32));
  const scale = Math.sqrt((mp * 1024 * 1024) / (pair[0] * pair[1]));
  const width = pyRound(pair[0] * scale / mult) * mult;
  const height = pyRound(pair[1] * scale / mult) * mult;
  return { width: Math.max(mult, width), height: Math.max(mult, height) };
}
function computeLength(duration) {
  let frames = Math.max(5, pyRound((Number(duration) || 0) * 24));
  frames += ((5 - (frames % 17)) % 17 + 17) % 17;
  return frames;
}

export function createH3Editor(host, options = {}) {
  if (!host) throw new Error('createH3Editor: host element required');
  const opts = Object.assign({
    initialText: '',
    initialMediaOpen: true,
    initialStructureOpen: true,
    onTextChange: null,
    onPanelChange: null,
    // Reference-slot controller supplied by the host page (see module header).
    // When absent the reference strip shows the "not linked" hint.
    media: null
  }, options);

  injectH3Style();

  host.innerHTML = '';
  const app = document.createElement('div');
  app.className = 'h3pi-app';
  app.dataset.media = opts.initialMediaOpen ? 'open' : 'closed';
  app.dataset.structure = opts.initialStructureOpen ? 'open' : 'closed';
  app.dataset.guide = 'closed';
  app.dataset.examples = 'closed';
  app.innerHTML = `
    <div class="h3pi-toolbar">
      <div class="h3pi-head-main">
        <div class="h3pi-skel-group" role="group" aria-label="骨架模板">
          <button type="button" class="h3pi-skel-btn primary" data-act="skel-six" title="空文本或纯骨架时插入/切换为六段式空模板；已写内容时不会直接覆盖">六段骨架</button>
          <button type="button" class="h3pi-skel-btn" data-act="skel-base" title="空文本或纯骨架时插入/切换为基础三字段空模板；已写内容时不会直接覆盖">三字段骨架</button>
          <button type="button" class="h3pi-skel-btn" data-act="toggle-examples" aria-expanded="false" title="官方示例模板：填入官方 H3 六段式 / 三字段示例；已有文字时再点一次确认覆盖（Ctrl+Z 可撤销）">示例<span class="h3pi-chev">${icon('chevron')}</span></button>
        </div>
        <div class="h3pi-head-actions">
          <button type="button" class="h3pi-btn ghost" data-act="copy" title="复制全文到剪贴板"><span class="btn-label">复制</span></button>
          <button type="button" class="h3pi-btn ghost" data-act="clear" title="清空提示词（需二次确认）"><span class="btn-label">清空</span></button>
        </div>
      </div>
      <div class="h3pi-head-tools">
        <button type="button" class="h3pi-btn toggle" data-act="toggle-media" aria-expanded="${opts.initialMediaOpen ? 'true' : 'false'}" title="展开/收起参考素材（同步自下游参考转视频节点）"><span>素材</span><span class="h3pi-pill" data-role="media-pill">图0 视0 音0</span><span class="h3pi-chev">${icon('chevron')}</span></button>
        <button type="button" class="h3pi-btn toggle" data-act="toggle-structure" aria-expanded="${opts.initialStructureOpen ? 'true' : 'false'}" title="展开/收起结构检查面板"><span>结构</span><span class="h3pi-pill" data-role="struct-pill">未识别</span><span class="h3pi-chev">${icon('chevron')}</span></button>
        <button type="button" class="h3pi-btn toggle" data-act="toggle-guide" aria-expanded="false" title="展开/收起术语速查：H3 固定用词（保留标记、任务类型、标签、段落标题）的含义，点击词条可插入"><span>术语</span><span class="h3pi-chev">${icon('chevron')}</span></button>
      </div>
    </div>
    <div class="h3pi-examples" data-panel="examples" role="region" aria-label="官方示例模板">
      <div class="h3pi-examples-head"><b>官方示例</b><span>点一行填入；已有文字时需再点一次确认覆盖（Ctrl+Z 可撤销）</span></div>
      <div class="h3pi-examples-list">
        ${EXAMPLES.map(ex => `<button type="button" class="h3pi-ex-row" data-example="${ex.id}" title="${esc(ex.desc)}">
          ${icon(ex.icon)}<span class="h3pi-ex-main"><span class="h3pi-ex-title">${esc(ex.title)}<em>${esc(ex.tag)}</em></span><span class="h3pi-ex-desc">${esc(ex.desc)} · ${ex.text.length} 字符</span></span>
        </button>`).join('')}
      </div>
    </div>
    <div class="h3pi-params" data-panel="params" aria-label="生成参数">
      <div class="h3pi-sec-head">
        <span class="h3pi-sec-title">${icon('sliders')}生成参数</span>
        <span class="h3pi-sec-note">输出 width · height · length</span>
        <span class="h3pi-sec-badges">
          <span class="h3pi-badge" data-role="params-res">576 × 736</span>
          <span class="h3pi-badge dim" data-role="params-len" title="24fps · 吸附到 17k+5 帧网格">→ 192 帧</span>
        </span>
      </div>
      <div class="h3pi-params-row">
        <div class="h3pi-fieldgroup">
          <label class="h3pi-field"><span class="h3pi-flabel">画幅</span><select class="h3pi-pselect" data-param="aspect_ratio" data-role="p-aspect" title="画幅比例（与 Resolution Selector 相同选项）"></select></label>
          <label class="h3pi-field"><span class="h3pi-flabel">百万像素</span><span class="h3pi-pnum-wrap"><input class="h3pi-pnum" data-param="megapixels" data-role="p-mp" type="number" step="0.01" min="0.1" max="16" title="目标总百万像素（1.0 MP ≈ 1024×1024 方形）"><em>MP</em></span></label>
          <label class="h3pi-field"><span class="h3pi-flabel">倍数</span><span class="h3pi-pnum-wrap"><input class="h3pi-pnum" data-param="multiple" data-role="p-mult" type="number" step="4" min="8" max="128" title="宽高对齐到该倍数（H3 画布常用 32）"><em>px</em></span></label>
        </div>
        <span class="h3pi-vsep" aria-hidden="true"></span>
        <div class="h3pi-fieldgroup">
          <label class="h3pi-field"><span class="h3pi-flabel">时长</span><span class="h3pi-pnum-wrap"><input class="h3pi-pnum" data-param="duration" data-role="p-dur" type="number" step="0.1" min="0.5" max="140" title="时长（秒），24fps 并吸附到 17k+5 帧网格"><em>秒</em></span></label>
        </div>
      </div>
    </div>
    <div class="h3pi-editor-wrap">
      <pre class="h3pi-backdrop" aria-hidden="true"><code></code></pre>
      <textarea class="h3pi-input" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" wrap="soft" aria-label="MiniMax H3 提示词编辑区"
        placeholder="在这里写 MiniMax H3 提示词…&#10;输入 &lt; 补全标签与对白 · 行首输入 sub / sum / ret / det / ove / non / int 补全段名&#10;输入 [ 补全任务类型与镜头 · 输入 @ 引用已接入的参考素材"></textarea>
    </div>
    <div class="h3pi-tip" data-role="tip">${icon('info')}<b data-role="tip-title" hidden></b><span class="h3pi-tip-text" data-role="tip-text">把光标放到标签或固定用词上看解释；不知道有哪些词时点右侧「术语速查」。</span><button type="button" class="h3pi-tip-more" data-act="open-guide" title="打开全部术语速查">术语速查 ›</button></div>
    <div class="h3pi-panel h3pi-media" data-panel="media">
      <div class="h3pi-panel-head">
        <span class="h3pi-panel-title">${icon('image')}参考素材</span>
        <span class="h3pi-note" data-role="media-note">同步自下游「参考转视频」节点</span>
        <span class="h3pi-counters">
          <span class="h3pi-counter pic" data-counter="picture"><i></i><b>0</b><em>/9</em></span>
          <span class="h3pi-counter vid" data-counter="video"><i></i><b>0</b><em>/3</em></span>
          <span class="h3pi-counter trk" data-counter="videoAudio"><i></i><b>0</b><em>/3</em></span>
          <span class="h3pi-counter aud" data-counter="audio"><i></i><b>0</b><em>/3</em></span>
        </span>
      </div>
      <div class="h3pi-media-body" data-role="media-body"></div>
      <div class="h3pi-media-hint" data-role="media-hint"></div>
    </div>
    <div class="h3pi-panel h3pi-struct" data-panel="structure">
      <div class="h3pi-panel-head">
        <span class="h3pi-panel-title">${icon('shield')}结构检查</span>
        <span class="h3pi-mode-badge" data-role="mode-badge">未识别</span>
        <span class="h3pi-note">本地字面检查：只看段落标题与标签引用，不分析、不改写内容</span>
      </div>
      <div class="h3pi-struct-body">
        <div class="h3pi-checklist" data-role="checklist"></div>
        <div class="h3pi-warnings" data-role="warnings"></div>
        <div class="h3pi-stats" data-role="stats"></div>
      </div>
    </div>
    <div class="h3pi-guide" data-panel="guide">
      <div class="h3pi-panel-head">
        <span class="h3pi-panel-title">${icon('info')}术语速查</span>
        <span class="h3pi-note">H3 固定用词与含义 · 点词条插入到光标处 · 光标放在正文词上也会显示解释</span>
        <button type="button" class="h3pi-guide-close" data-act="toggle-guide" title="收起术语速查">收起</button>
      </div>
      <div class="h3pi-guide-body" data-role="guide-body"></div>
    </div>
    <div class="h3pi-foot">
      <span data-role="foot-pos">行 1 · 列 1</span>
      <span class="dot-sep">·</span>
      <span data-role="foot-count">0 字符</span>
      <span class="h3pi-foot-right">文字随工作流保存 · 素材槽位同步自参考转视频节点 · v1.0.0</span>
    </div>`;
  host.appendChild(app);

  const q = sel => app.querySelector(sel);
  const editor = q('.h3pi-input');
  const editorWrap = q('.h3pi-editor-wrap');
  const backdrop = q('.h3pi-backdrop');
  const backdropCode = q('.h3pi-backdrop code');
  const mediaBody = q('[data-role="media-body"]');
  const mediaHint = q('[data-role="media-hint"]');
  const mediaNote = q('[data-role="media-note"]');
  const footPos = q('[data-role="foot-pos"]');
  const footCount = q('[data-role="foot-count"]');
  const checklistEl = q('[data-role="checklist"]');
  const warningsEl = q('[data-role="warnings"]');
  const statsEl = q('[data-role="stats"]');
  const modeBadge = q('[data-role="mode-badge"]');
  const mediaPill = q('[data-role="media-pill"]');
  const structPill = q('[data-role="struct-pill"]');
  const btnSix = q('[data-act="skel-six"]');
  const btnBase = q('[data-act="skel-base"]');
  const btnClear = q('[data-act="clear"]');
  const exBtn = q('[data-act="toggle-examples"]');
  const examplesEl = q('.h3pi-examples');
  const tipEl = q('[data-role="tip"]');
  const tipTitle = q('[data-role="tip-title"]');
  const tipText = q('[data-role="tip-text"]');
  const guideBody = q('[data-role="guide-body"]');
  const paramsRes = q('[data-role="params-res"]');
  const paramsLen = q('[data-role="params-len"]');
  const pAspect = q('[data-role="p-aspect"]');
  const pMp = q('[data-role="p-mp"]');
  const pMult = q('[data-role="p-mult"]');
  const pDur = q('[data-role="p-dur"]');

  const toastRoot = ensureToastRoot();
  const toastOwner = 'h3pi-' + Math.random().toString(36).slice(2);

  const menu = document.createElement('div');
  menu.className = 'h3pi-ac-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', '补全候选');
  document.body.appendChild(menu);

  // 智能预测弹层（与补全菜单互斥；复用 .ac-menu 的行样式）
  const pred = document.createElement('div');
  pred.className = 'h3pi-ac-menu h3pi-pred';
  pred.hidden = true;
  pred.setAttribute('role', 'listbox');
  pred.setAttribute('aria-label', '智能预测');
  document.body.appendChild(pred);

  const ac = new AbortController();
  const sig = { signal: ac.signal };

  const state = {
    media: [],
    counters: { picture: 0, video: 0, audio: 0 },
    context: null,
    activeIndex: 0,
    composing: false,
    applying: false,
    compScheduling: 0,
    destroyed: false,
    armedTimers: new Map(),
    armedBtn: null,
    toastTimers: new Set(),
    rafId: 0,
    dragDepth: 0,
    savedSel: null,
    tipGroup: '',
    menuSig: '',
    pred: null,
    predPos: 0,
    predIndex: 0,
    predKey: '',
    predSig: '',
    predDismissKey: null,
    predRaf: 0,
    predSced: 0,
    predPending: null
  };

  /* ---------- toast ---------- */
  function toast(msg, type = 'info', ms = 2800) {
    if (state.destroyed || !toastRoot) return;
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.dataset.owner = toastOwner;
    const dot = document.createElement('span');
    dot.className = 'toast-dot';
    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(dot);
    el.appendChild(span);
    toastRoot.appendChild(el);
    requestAnimationFrame(() => { if (!state.destroyed) el.classList.add('show'); });
    const t1 = setTimeout(() => {
      state.toastTimers.delete(t1);
      if (state.destroyed) return;
      el.classList.remove('show');
      const t2 = setTimeout(() => {
        state.toastTimers.delete(t2);
        if (!state.destroyed) el.remove();
      }, 240);
      state.toastTimers.add(t2);
    }, ms);
    state.toastTimers.add(t1);
  }

  /* ---------- panels ---------- */
  function setPanelOpen(name, open) {
    const key = (name === 'media' || name === 'guide') ? name : 'structure';
    app.dataset[key] = open ? 'open' : 'closed';
    const btn = q('[data-act="toggle-' + key + '"]');
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      if (key === 'guide' && app.dataset.examples === 'open') setExamplesOpen(false);
      // Pin the glossary overlay right below the header, whatever height it wraps to.
      const tb = q('.h3pi-toolbar');
      const overlays = app.querySelectorAll('.h3pi-guide');
      if (tb) {
        const top = ((tb.offsetTop || 0) + tb.offsetHeight) + 'px';
        for (let i = 0; i < overlays.length; i++) overlays[i].style.top = top;
      }
    }
    try { opts.onPanelChange?.(key, !!open); } catch (e) { console.error(e); }
  }
  function isPanelOpen(name) {
    return app.dataset[name] === 'open';
  }
  function togglePanel(name) {
    setPanelOpen(name, !isPanelOpen(name));
  }

  /* ---------- official example templates popover ---------- */
  let exampleArmed = null;
  function resetExampleArmed() {
    if (!exampleArmed) return;
    const prev = examplesEl && examplesEl.querySelector('.h3pi-ex-row[data-example="' + exampleArmed + '"]');
    if (prev) prev.classList.remove('armed');
    exampleArmed = null;
  }
  function setExamplesOpen(open) {
    app.dataset.examples = open ? 'open' : 'closed';
    if (exBtn) exBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      const tb = q('.h3pi-toolbar');
      if (tb && examplesEl) examplesEl.style.top = ((tb.offsetTop || 0) + tb.offsetHeight + 4) + 'px';
      if (isPanelOpen('guide')) setPanelOpen('guide', false);
    } else {
      resetExampleArmed();
    }
  }
  function fillExample(id) {
    const ex = EXAMPLES.find(x => x.id === id);
    if (!ex) return;
    const current = editor.value;
    if (current.trim() !== '' && exampleArmed !== id) {
      resetExampleArmed();
      exampleArmed = id;
      const row = examplesEl && examplesEl.querySelector('.h3pi-ex-row[data-example="' + id + '"]');
      if (row) row.classList.add('armed');
      toast('再点一次「' + ex.title + '」才会替换当前文本（Ctrl+Z 可撤销）', 'warn', 3800);
      return;
    }
    replaceRange(0, current.length, ex.text, 0, 0);
    editor.scrollTop = 0;
    backdrop.scrollTop = 0;
    setExamplesOpen(false);
    toast('已填入官方示例：' + ex.title + '（Ctrl+Z 可撤销）', 'ok', 3200);
  }

  /* ---------- inline generation parameters (values live in the native widgets) ---------- */
  function paramSpec() {
    try { return (opts.params && typeof opts.params.spec === 'function' && opts.params.spec()) || {}; } catch (e) { return {}; }
  }
  function fillSelect(el, values, fallback) {
    if (!el) return;
    const list = (Array.isArray(values) && values.length ? values : fallback || []).map(String);
    const sig = list.join('\u0001');
    if (el.dataset.optSig === sig) return;
    el.dataset.optSig = sig;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < list.length; i++) {
      const o = document.createElement('option');
      o.value = list[i]; o.textContent = list[i];
      frag.appendChild(o);
    }
    el.innerHTML = '';
    el.appendChild(frag);
  }
  function setSelectVal(el, value) {
    if (!el) return;
    const s = String(value);
    if (el.value === s) return;
    let has = false;
    for (let i = 0; i < el.options.length; i++) if (el.options[i].value === s) { has = true; break; }
    if (!has) { const o = document.createElement('option'); o.value = s; o.textContent = s; el.appendChild(o); }
    el.value = s;
  }
  function numText(name, v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return String(v == null ? '' : v);
    if (name === 'duration') {
      // External workflows can hold e.g. 8.25; keep extra decimals instead of
      // rounding the displayed value away from the actual native widget value.
      return Math.abs(v * 10 - Math.round(v * 10)) < 1e-9 ? v.toFixed(1) : String(v);
    }
    if (name === 'megapixels') return v.toFixed(2);
    return String(v);
  }
  function setNumInput(el, value, force) {
    if (!el) return;
    if (!force && document.activeElement === el) return; // never fight the field being edited
    if (el.value !== value) el.value = value;
  }
  function syncParams() {
    if (!opts.params || typeof opts.params.get !== 'function') return;
    let p; try { p = opts.params.get(); } catch (e) { p = null; }
    if (!p) return;
    const spec = paramSpec();
    fillSelect(pAspect, spec.aspectRatios, P_ASPECT_FALLBACK);
    const r = spec.ranges || {};
    const numFields = [[pMp, 'megapixels'], [pMult, 'multiple'], [pDur, 'duration']];
    for (let i = 0; i < numFields.length; i++) {
      const el = numFields[i][0], name = numFields[i][1];
      if (!el) continue;
      const rg = r[name];
      if (rg) {
        if (rg.min != null) el.min = String(rg.min);
        if (rg.max != null) el.max = String(rg.max);
        if (rg.step != null) el.step = String(rg.step);
      }
      setNumInput(el, numText(name, p[name]));
    }
    setSelectVal(pAspect, p.aspect_ratio);
    const res = computeResolution(p.aspect_ratio, p.megapixels, p.multiple);
    if (paramsRes) paramsRes.textContent = res.width + ' × ' + res.height;
    if (paramsLen) paramsLen.textContent = '→ ' + computeLength(p.duration) + ' 帧';
  }
  function applyParamInput(el) {
    if (!opts.params || typeof opts.params.set !== 'function') return;
    const name = el.dataset.param;
    if (!name) return;
    if (name === 'aspect_ratio') {
      opts.params.set(name, String(el.value));
      syncParams();
      return;
    }
    let n = Number(el.value);
    if (el.value === '' || !Number.isFinite(n)) { syncParams(); return; }
    const mn = Number(el.min), mx = Number(el.max);
    if (Number.isFinite(mn)) n = Math.max(mn, n);
    if (Number.isFinite(mx)) n = Math.min(mx, n);
    if (name === 'multiple') n = Math.round(n);
    opts.params.set(name, n);
    syncParams();
    // syncParams deliberately skips the focused field; after clamping
    // (e.g. 0.01 -> 0.1) force the display back in sync with the native widget.
    try {
      const p = opts.params.get();
      if (p && p[name] != null) setNumInput(el, numText(name, p[name]), true);
    } catch (e) {}
  }
  app.addEventListener('change', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('[data-param]') : null;
    if (!el || !el.closest('.h3pi-params')) return;
    applyParamInput(el);
  }, sig);

  /* ---------- editor highlight / counters ---------- */
  const HL_BASE = String.raw`(<(?:Subject|Picture|Video|Audio)\s+\d+>|<d>|<\/d>|<scenetrans>|<cutoff>|\(S\d+(?:,S\d+)*\)|\[Shot\s*\d+\]|\[(?:keyframe completion|reference generation|video editing|video continuation|audio reuse|audio reference)(?:\s*\+\s*(?:keyframe completion|reference generation|video editing|video continuation|audio reuse|audio reference))*\]|At \d{2}:\d{2}\.\d{3})`;
  const HL_RE = new RegExp(HL_BASE, 'g');
  const HL_RET_RE = new RegExp(HL_BASE + String.raw`|(\b(?:fully_preserved|partially_preserved|attribute_transfer|weak_reference|fully_copy|partially_copy|reference)\b)`, 'g');

  function tokenClass(tok, isRetGroup) {
    if (isRetGroup) return 'hl-ret';
    if (tok[0] === '<') {
      const mm = /^<(Subject|Picture|Video|Audio)\s+(\d+)>$/.exec(tok);
      if (mm) {
        const kind = mm[1].toLowerCase();
        let cls = 'hl-tag ' + kind;
        if (kind !== 'subject' && !findMedia(state.media, kind, parseInt(mm[2], 10))) cls += ' missing';
        return cls;
      }
      return 'hl-tag dialog';
    }
    if (tok[0] === '(') return 'hl-speaker';
    if (tok.startsWith('[Shot')) return 'hl-shot';
    if (tok[0] === '[') return 'hl-task';
    if (tok.startsWith('At ')) return 'hl-time';
    return 'hl-ret';
  }

  function tokenizeToHtml(raw, inRetention) {
    const re = inRetention ? HL_RET_RE : HL_RE;
    re.lastIndex = 0;
    let out = '', last = 0, m;
    while ((m = re.exec(raw))) {
      if (m.index > last) out += esc(raw.slice(last, m.index));
      const tok = m[0];
      out += '<span class="' + tokenClass(tok, m[2] != null) + '">' + esc(tok) + '</span>';
      last = m.index + tok.length;
    }
    out += esc(raw.slice(last));
    return out;
  }

  // Backdrop = hidden layout twin of the textarea. It carries the same text,
  // font, padding and wrapping, but paints nothing: it only exists so we can
  // measure where each token (hl-*) sits. The visible tint bands are then drawn
  // as an SVG background-image INSIDE the textarea itself (paintHighlights), so
  // the highlight never depends on a sibling stacking above the native textarea.
  // Lines are diffed by their highlighted HTML so unchanged lines are never touched.
  state.bdLines = [];

  function renderBackdrop() {
    if (state.destroyed) return;
    const val = editor.value;
    const lines = val.split('\n');
    const cache = state.bdLines;
    let curSection = null, off = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineStart = off;
      off += line.length + 1;
      const hs = parseSectionLine(line);
      let isHeader = false;
      if (hs) { curSection = hs.id; isHeader = true; }
      let html;
      if (isHeader) {
        const prefix = line.slice(0, line.length - hs.rest.length);
        html = '<span class="hl-section">' + esc(prefix) + '</span>' + tokenizeToHtml(hs.rest, false);
      } else {
        html = tokenizeToHtml(line, curSection === 'retention_analysis');
      }
      const prev = cache[i];
      if (!prev) {
        const el = document.createElement('span');
        el.innerHTML = html;
        const nl = document.createTextNode('\n');
        backdropCode.appendChild(el);
        backdropCode.appendChild(nl);
        cache.push({ html, el, nl });
      } else if (prev.html !== html) {
        prev.el.innerHTML = html;
        prev.html = html;
      }
    }
    while (cache.length > lines.length) {
      const last = cache.pop();
      last.el.remove();
      if (last.nl && last.nl.parentNode) last.nl.parentNode.removeChild(last.nl);
    }
    if (backdrop.scrollTop !== editor.scrollTop) backdrop.scrollTop = editor.scrollTop;
    if (backdrop.scrollLeft !== editor.scrollLeft) backdrop.scrollLeft = editor.scrollLeft;
    paintHighlights();
  }

  // ---- highlight bands painted inside the textarea as an SVG background ----
  // The textarea's own background/colour/text all live in one paint layer, so no
  // sibling overlay is involved (immune to overlay stacking quirks and flicker).
  // Coordinates are computed in content space from the hidden twin's token rects
  // and the background is shifted by -scrollLeft/-scrollTop to stay glued to text.
  const HL_BANDS = {
    section: { fill: '#82d5ff', fo: 0.15, grad: true, line: '#82d5ff', lo: 0.60 },
    tag:     { fill: '#ffbf7a', fo: 0.13, line: '#ffbf7a', lo: 0.55 },
    subject: { fill: '#ffc078', fo: 0.16, line: '#ffc078', lo: 0.64 },
    picture: { fill: '#6fc9ff', fo: 0.16, line: '#6fc9ff', lo: 0.64 },
    video:   { fill: '#c9a0ff', fo: 0.16, line: '#c9a0ff', lo: 0.64 },
    audio:   { fill: '#7fe0a0', fo: 0.15, line: '#7fe0a0', lo: 0.62 },
    dialog:  { fill: '#ff96b8', fo: 0.15, line: '#ff96b8', lo: 0.62 },
    missing: { fill: '#ff7d7d', fo: 0.18, line: '#ff7d7d', lo: 0.80 },
    speaker: { fill: '#ff96b8', fo: 0.14, line: '#ff96b8', lo: 0.58 },
    shot:    { fill: '#a5dd7a', fo: 0.14, line: '#a5dd7a', lo: 0.58 },
    task:    { fill: '#d8b4ff', fo: 0.14, line: '#d8b4ff', lo: 0.58 },
    ret:     { fill: '#67d9cb', fo: 0.13, line: '#67d9cb', lo: 0.52 },
    time:    { fill: '#93a0b8', fo: 0.13, line: '', lo: 0 },
  };
  function bandKeyOf(el) {
    const cl = el.classList;
    if (cl.contains('hl-section')) return 'section';
    if (cl.contains('hl-tag')) {
      const kinds = ['missing', 'subject', 'picture', 'video', 'audio', 'dialog'];
      for (let i = 0; i < kinds.length; i++) if (cl.contains(kinds[i])) return kinds[i];
      return 'tag';
    }
    if (cl.contains('hl-speaker')) return 'speaker';
    if (cl.contains('hl-shot')) return 'shot';
    if (cl.contains('hl-task')) return 'task';
    if (cl.contains('hl-ret')) return 'ret';
    if (cl.contains('hl-time')) return 'time';
    return '';
  }
  let lastHlUri = '';
  function syncHlPos() {
    editor.style.backgroundPosition = (-editor.scrollLeft) + 'px ' + (-editor.scrollTop) + 'px';
  }
  function paintHighlights() {
    if (state.destroyed || !backdropCode) return;
    const taRect = editor.getBoundingClientRect();
    // The node's DOM widget may be CSS-transformed (canvas zoom), so viewport
    // rects are scaled; convert back to the textarea's local layout px.
    const kx = editor.offsetWidth ? taRect.width / editor.offsetWidth : 1;
    const ky = editor.offsetHeight ? taRect.height / editor.offsetHeight : 1;
    const sx = editor.scrollLeft, sy = editor.scrollTop;
    const W = Math.max(editor.scrollWidth, editor.clientWidth);
    const H = Math.max(editor.scrollHeight, editor.clientHeight);
    const groups = new Map();
    const spans = backdropCode.querySelectorAll('span[class]');
    for (let s = 0; s < spans.length; s++) {
      const el = spans[s];
      const key = bandKeyOf(el);
      if (!key) continue;
      let rects = groups.get(key);
      if (!rects) { rects = []; groups.set(key, rects); }
      const list = el.getClientRects();
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        if (r.width < 1 || r.height < 1) continue;
        const x = (r.left - taRect.left) / kx + sx;
        const y = (r.top - taRect.top) / ky + sy;
        rects.push([x.toFixed(1), y.toFixed(1), (r.width / kx).toFixed(1), (r.height / ky).toFixed(1)]);
      }
    }
    if (!groups.size) {
      if (lastHlUri) { lastHlUri = ''; editor.style.backgroundImage = 'none'; }
      syncHlPos();
      return;
    }
    let body = '';
    groups.forEach((rects, key) => {
      const b = HL_BANDS[key] || HL_BANDS.tag;
      let bands = '', lines = '';
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        bands += '<rect x="' + r[0] + '" y="' + r[1] + '" width="' + r[2] + '" height="' + r[3] + '" rx="3"/>';
        if (b.line) {
          const ly = (+r[1] + +r[3] - 2).toFixed(1);
          lines += '<rect x="' + r[0] + '" y="' + ly + '" width="' + r[2] + '" height="2"/>';
        }
      }
      if (b.grad) {
        body += '<g fill="url(#gSec)">' + bands + '</g>';
      } else {
        body += '<g fill="' + b.fill + '" fill-opacity="' + b.fo + '">' + bands + '</g>';
      }
      if (lines) body += '<g fill="' + b.line + '" fill-opacity="' + b.lo + '">' + lines + '</g>';
    });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">'
      + '<defs><linearGradient id="gSec" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#82d5ff" stop-opacity=".17"/><stop offset="1" stop-color="#82d5ff" stop-opacity=".04"/></linearGradient></defs>'
      + body + '</svg>';
    const uri = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
    if (uri !== lastHlUri) {
      lastHlUri = uri;
      editor.style.backgroundImage = uri;
      editor.style.backgroundRepeat = 'no-repeat';
      editor.style.backgroundSize = W + 'px ' + H + 'px';
    }
    syncHlPos();
  }

  // Coalesce decoration refreshes triggered by layout changes (resize / fonts).
  let bdRaf = 0;
  function scheduleBackdrop() {
    if (state.destroyed || bdRaf) return;
    bdRaf = requestAnimationFrame(() => {
      bdRaf = 0;
      if (!state.destroyed) renderBackdrop();
    });
  }

  function updateFoot() {
    const t = editor.value;
    const en = (t.match(/[A-Za-z][A-Za-z'’\-]*/g) || []).length;
    const zh = (t.match(/[\u4e00-\u9fff]/g) || []).length;
    let s = t.length + ' 字符 · 英文词 ' + en;
    if (zh) s += ' · 中文 ' + zh + ' 字';
    footCount.textContent = s;
    updatePos();
  }
  function updatePos() {
    const pos = editor.selectionStart == null ? 0 : editor.selectionStart;
    if (document.activeElement === editor && editor.selectionEnd != null) state.savedSel = { start: editor.selectionStart, end: editor.selectionEnd };
    const before = editor.value.slice(0, pos);
    const nl = before.lastIndexOf('\n');
    const lineNo = countMatches(before, /\n/g) + 1;
    const col = pos - nl;
    footPos.textContent = '行 ' + lineNo + ' · 列 ' + col;
    updateTip();
  }

  /* ---------- caret guidance bar + glossary ---------- */
  let lastTipKey = null;
  const TIP_DEFAULT = '把光标放到标签或固定用词上看解释；不知道有哪些词时点右侧「术语速查」。';

  function updateTip() {
    if (state.destroyed || state.composing) return;
    let info = null;
    try { info = describeCaret(editor.value, editor.selectionStart == null ? editor.value.length : editor.selectionStart); } catch (e) { info = null; }
    const key = info ? (info.key + '|' + info.text) : '__default';
    if (key === lastTipKey) return;
    lastTipKey = key;
    state.tipGroup = info ? (info.group || '') : '';
    tipEl.classList.toggle('has-term', !!info);
    if (info) {
      tipTitle.hidden = false;
      tipTitle.textContent = info.title;
      tipText.textContent = info.text;
      tipEl.title = info.title + '：' + info.text;
    } else {
      tipTitle.hidden = true;
      tipTitle.textContent = '';
      tipText.textContent = TIP_DEFAULT;
      tipEl.title = TIP_DEFAULT;
    }
  }

  function renderGuide() {
    if (!guideBody) return;
    guideBody.innerHTML = '';
    for (const g of GLOSSARY) {
      const wrap = document.createElement('div');
      wrap.className = 'h3pi-gloss-group';
      wrap.dataset.guideGroup = g.id;
      const head = document.createElement('div');
      head.className = 'h3pi-gloss-head';
      const b = document.createElement('b');
      b.textContent = g.title;
      const note = document.createElement('span');
      note.className = 'h3pi-gloss-note';
      note.textContent = g.note;
      head.appendChild(b);
      head.appendChild(note);
      wrap.appendChild(head);
      if (g.table) {
        // Bilingual reference table: official term | Chinese gloss | clickable sentence form
        const table = document.createElement('div');
        table.className = 'h3pi-cam-table';
        const hrow = document.createElement('div');
        hrow.className = 'h3pi-cam-row head';
        for (const t of ['英文（官方词 / 句式）', '中文含义', '说明（点行插入句式）']) {
          const sp = document.createElement('span');
          sp.textContent = t;
          hrow.appendChild(sp);
        }
        table.appendChild(hrow);
        g.items.forEach((it, idx) => {
          if (idx === CAMERA_MOVES.length) {
            const sub = document.createElement('div');
            sub.className = 'h3pi-cam-sub';
            sub.textContent = '幅度 / 速度（可选后缀：只在有意义时加；中幅度与常速通常省略）';
            table.appendChild(sub);
          }
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'h3pi-cam-row';
          row.dataset.gloss = '1';
          row.title = (it.insert ? '点击插入到光标处：' + it.insert.trim() + ' · ' : '') + it.desc;
          const c1 = document.createElement('span');
          c1.className = 'cam-en';
          const code = document.createElement('code');
          code.textContent = it.term;
          c1.appendChild(code);
          if (it.ins && it.ins !== it.term) {
            const em = document.createElement('em');
            em.textContent = it.ins;
            c1.appendChild(em);
          }
          const c2 = document.createElement('span');
          c2.className = 'cam-zh';
          c2.textContent = it.zh;
          const c3 = document.createElement('span');
          c3.className = 'cam-desc';
          c3.textContent = it.desc;
          row.appendChild(c1);
          row.appendChild(c2);
          row.appendChild(c3);
          row._glossEntry = it;
          table.appendChild(row);
        });
        const rule = document.createElement('div');
        rule.className = 'h3pi-cam-rule';
        rule.textContent = '官方例句：The camera pushes in with small amplitude at slow speed toward the folded letter in her hands. ｜ 中文写法可直接写「镜头缓缓推近」。';
        table.appendChild(rule);
        wrap.appendChild(table);
        guideBody.appendChild(wrap);
        continue;
      }
      for (const it of g.items) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'h3pi-gloss-row';
        row.dataset.gloss = '1';
        row.title = (it.insert || it.dyn ? '点击插入到光标处：' : '') + it.desc;
        const code = document.createElement('code');
        code.textContent = it.term;
        const desc = document.createElement('span');
        desc.textContent = it.desc;
        row.appendChild(code);
        row.appendChild(desc);
        row._glossEntry = it;
        wrap.appendChild(row);
      }
      guideBody.appendChild(wrap);
    }
  }

  function glossaryInsertText(it) {
    if (!it) return '';
    if (it.dyn === 'Subject') return '<Subject ' + nextFreeSubjectNumber(editor.value) + '> ';
    if (it.dyn === 'Picture' || it.dyn === 'Video' || it.dyn === 'Audio') {
      return '<' + it.dyn + ' ' + nextTagNumber(editor.value, it.dyn) + '> ';
    }
    if (it.dyn === 'Shot') return '[Shot ' + nextShot(editor.value) + '] ';
    if (it.dyn === 'Speaker') return '(S' + nextSpeaker(editor.value) + ') ';
    return it.insert || '';
  }

  function openGuide(groupId) {
    setPanelOpen('guide', true);
    if (!groupId || !guideBody) return;
    const target = guideBody.querySelector('[data-guide-group="' + groupId + '"]');
    if (!target) return;
    const gr = guideBody.getBoundingClientRect();
    const tr = target.getBoundingClientRect();
    guideBody.scrollTop += (tr.top - gr.top);
  }

  /* ---------- autocomplete menu ---------- */
  // Off-screen measuring box for caret coordinates, reused across calls (creating a
  // fresh element on every frame forced a full layout on each keystroke).
  let caretMirror = null, caretMarker = null;
  function caretCoords(ta, pos) {
    const rect = ta.getBoundingClientRect();
    const cs = getComputedStyle(ta);
    if (!caretMirror) {
      caretMirror = document.createElement('div');
      caretMirror.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;margin:0;border:0;box-sizing:border-box;white-space:pre-wrap;overflow-wrap:break-word;word-break:break-word;';
      caretMarker = document.createElement('span');
    }
    if (!caretMirror.isConnected) document.body.appendChild(caretMirror);
    const props = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'tabSize'];
    for (const p of props) { try { caretMirror.style[p] = cs[p]; } catch (e) {} }
    caretMirror.style.width = ta.clientWidth + 'px';
    caretMirror.textContent = ta.value.slice(0, pos);
    const nextCh = ta.value[pos];
    caretMarker.textContent = (!nextCh || nextCh === '\n') ? '\u200b' : nextCh;
    caretMirror.appendChild(caretMarker);
    const mr = caretMirror.getBoundingClientRect();
    const kr = caretMarker.getBoundingClientRect();
    const lineHeight = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) * 1.66) || 21;
    // The DOM widget overlay may be scaled by the canvas zoom; the mirror is unscaled CSS px.
    const scale = ta.offsetWidth > 0 ? rect.width / ta.offsetWidth : 1;
    const xLocal = (kr.left - mr.left) - ta.scrollLeft;
    const yLocal = (kr.top - mr.top) - ta.scrollTop;
    const krH = kr.height || parseFloat(cs.fontSize) || 13;
    const lineTop = rect.top + (yLocal - Math.max(0, (lineHeight - krH) / 2)) * scale;
    caretMirror.removeChild(caretMarker);
    const lh = lineHeight * scale;
    return { left: rect.left + xLocal * scale, lineTop, lineBottom: lineTop + lh, lineHeight: lh };
  }

  function positionMenu() {
    const ctx = state.context;
    if (!ctx || state.destroyed || menu.hidden) return;
    // Anchor horizontally to the start of the typed token (not the moving caret)
    // so the panel stays put while the word grows instead of sliding every key.
    const cEnd = caretCoords(editor, ctx.end);
    const anchor = ctx.start != null ? ctx.start : ctx.end;
    const cStart = anchor !== ctx.end ? caretCoords(editor, anchor) : cEnd;
    const mr = menu.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, pad = 8, gap = 6;
    let left = Math.min(Math.max(pad, cStart.left), Math.max(pad, vw - mr.width - pad));
    let top = cEnd.lineBottom + gap;
    if (top + mr.height > vh - pad) {
      const above = cEnd.lineTop - gap - mr.height;
      top = above >= pad ? above : Math.max(pad, vh - mr.height - pad);
    }
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
  }

  function startMenuPositionLoop() {
    cancelAnimationFrame(state.rafId);
    let lastSig = '';
    const tick = () => {
      if (state.destroyed || !state.context || menu.hidden) { state.rafId = 0; return; }
      // Only recompute the caret box when the editor actually moved / scrolled / changed.
      const r = editor.getBoundingClientRect();
      const sig = Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width) + ',' + Math.round(r.height) + ',' + editor.scrollTop + ',' + editor.value.length;
      if (sig !== lastSig) { lastSig = sig; positionMenu(); }
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function scrollActiveIntoView() {
    const row = menu.querySelector('.ac-item.active');
    const list = menu.querySelector('.ac-list');
    if (!row || !list) return;
    const rt = row.getBoundingClientRect();
    const lt = list.getBoundingClientRect();
    if (rt.bottom > lt.bottom) list.scrollTop += rt.bottom - lt.bottom + 4;
    else if (rt.top < lt.top) list.scrollTop -= lt.top - rt.top + 4;
  }

  function highlightActive() {
    const rows = menu.querySelectorAll('.ac-item');
    if (!rows.length) return;
    state.activeIndex = ((state.activeIndex % rows.length) + rows.length) % rows.length;
    rows.forEach((r, i) => r.classList.toggle('active', i === state.activeIndex));
    const cur = rows[state.activeIndex];
    if (cur) menu.setAttribute('aria-activedescendant', cur.id);
    scrollActiveIntoView();
  }

  function renderMenu() {
    const ctx = state.context;
    if (!ctx) { menu.hidden = true; return; }
    menu.hidden = false;

    const head = document.createElement('div');
    head.className = 'ac-head';
    head.innerHTML = '<span class="ac-title">' + esc(ctx.title) + '</span>' + (ctx.hint ? '<span class="ac-head-hint">' + esc(ctx.hint) + '</span>' : '');

    const list = document.createElement('div');
    list.className = 'ac-list';
    list.setAttribute('role', 'listbox');

    const items = ctx.items || [];
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'ac-empty';
      empty.textContent = ctx.emptyText || '没有匹配的候选项';
      list.appendChild(empty);
    } else {
      if (state.activeIndex >= items.length) state.activeIndex = 0;
      let lastGroup = null;
      items.forEach((it, i) => {
        if (it.group && it.group !== lastGroup) {
          const g = document.createElement('div');
          g.className = 'ac-group';
          g.textContent = it.group;
          list.appendChild(g);
          lastGroup = it.group;
        }
        const row = document.createElement('div');
        row.className = 'ac-item' + (i === state.activeIndex ? ' active' : '');
        row.id = 'h3pi-ac-item-' + i;
        row.setAttribute('role', 'option');
        row.dataset.index = String(i);

        const ic = document.createElement('span');
        ic.className = 'ac-ico';
        if (it.thumb) {
          const img = document.createElement('img');
          img.src = it.thumb;
          img.alt = '';
          ic.appendChild(img);
        } else {
          ic.innerHTML = icon(it.icon || 'circle');
        }
        row.appendChild(ic);

        const main = document.createElement('span');
        main.className = 'ac-main';
        const lab = document.createElement('span');
        lab.className = 'ac-label';
        lab.textContent = it.label;
        const sub = document.createElement('span');
        sub.className = 'ac-sub';
        sub.textContent = it.sub || '';
        main.appendChild(lab);
        if (it.sub) main.appendChild(sub);
        row.appendChild(main);

        if (it.meta) {
          const meta = document.createElement('span');
          meta.className = 'ac-meta';
          meta.textContent = it.meta;
          row.appendChild(meta);
        }
        list.appendChild(row);
      });
    }

    const foot = document.createElement('div');
    foot.className = 'ac-foot';
    foot.innerHTML = '<kbd>↑</kbd><kbd>↓</kbd><span>选择</span><kbd>Enter</kbd><kbd>Tab</kbd><span>插入</span><kbd>Esc</kbd><span>关闭</span>'
      + (ctx.type === 'task' ? '<span class="ac-foot-note">' + (ctx.hint ? esc(ctx.hint) : '') + '</span>' : '');

    menu.replaceChildren(head, list, foot);
    positionMenu();
    scrollActiveIntoView();
    startMenuPositionLoop();
  }

  /* ---------- 智能预测弹层（仅建议，Tab/点击才插入） ---------- */
  // A prediction only appears after a short pause. Without this, typing straight
  // through a trigger point (e.g. "<Subject 1> " then "a girl ...") flashes a large
  // popup until the next key hides it again. 450ms is longer than a normal
  // inter-key gap (~150-350ms) so prose typing stays calm; a real pause still
  // brings the suggestion up quickly.
  const PRED_SHOW_DELAY = 450;
  let predShowTimer = 0;
  function cancelPredShow() {
    if (predShowTimer) { clearTimeout(predShowTimer); predShowTimer = 0; }
    state.predPending = null;
  }
  function flushPredPending() {
    const q = state.predPending;
    if (!q) return false;
    cancelPredShow();
    if (state.destroyed || state.composing || state.applying) return false;
    if (document.activeElement !== editor) return false;
    if (app.dataset.guide === 'open') return false;
    if (state.context && !menu.hidden) return false;
    if (editor.selectionStart !== q.s || editor.selectionEnd !== q.s) return false;
    if (q.dismissKey === state.predDismissKey) return false;
    state.pred = q.p;
    state.predSig = q.sig;
    state.predKey = q.dismissKey;
    state.predPos = q.s;
    state.predIndex = 0;
    renderPrediction(q.p);
    return true;
  }
  function hidePrediction() {
    cancelPredShow();
    if (state.predRaf) { cancelAnimationFrame(state.predRaf); state.predRaf = 0; }
    if (!pred.hidden) { pred.hidden = true; pred.replaceChildren(); }
    state.pred = null;
    state.predKey = '';
    state.predSig = '';
    state.predIndex = 0;
  }

  function positionPrediction() {
    const p = state.pred;
    if (!p || state.destroyed || pred.hidden) return;
    const cEnd = caretCoords(editor, state.predPos);
    const anchor = p.start != null ? p.start : state.predPos;
    const cStart = anchor !== state.predPos ? caretCoords(editor, anchor) : cEnd;
    const mr = pred.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, pad = 8, gap = 6;
    let left = Math.min(Math.max(pad, cStart.left), Math.max(pad, vw - mr.width - pad));
    let top = cEnd.lineBottom + gap;
    if (top + mr.height > vh - pad) {
      const above = cEnd.lineTop - gap - mr.height;
      top = above >= pad ? above : Math.max(pad, vh - mr.height - pad);
    }
    pred.style.left = Math.round(left) + 'px';
    pred.style.top = Math.round(top) + 'px';
  }

  function predPositionLoop() {
    cancelAnimationFrame(state.predRaf);
    let lastSig = '';
    const tick = () => {
      if (state.destroyed || !state.pred || pred.hidden) { state.predRaf = 0; return; }
      const r = editor.getBoundingClientRect();
      const sig = Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width) + ',' + Math.round(r.height) + ',' + editor.scrollTop + ',' + state.predPos;
      if (sig !== lastSig) { lastSig = sig; positionPrediction(); }
      state.predRaf = requestAnimationFrame(tick);
    };
    state.predRaf = requestAnimationFrame(tick);
  }

  function updatePredActive() {
    const rows = pred.querySelectorAll('.ac-item');
    if (!rows.length) return;
    state.predIndex = ((state.predIndex % rows.length) + rows.length) % rows.length;
    rows.forEach((r, i) => r.classList.toggle('active', i === state.predIndex));
    const cur = rows[state.predIndex];
    if (!cur) return;
    pred.setAttribute('aria-activedescendant', cur.id);
    const list = pred.querySelector('.ac-list');
    if (!list) return;
    const rt = cur.getBoundingClientRect(), lt = list.getBoundingClientRect();
    if (rt.bottom > lt.bottom) list.scrollTop += rt.bottom - lt.bottom + 4;
    else if (rt.top < lt.top) list.scrollTop -= lt.top - rt.top + 4;
  }

  function renderPrediction(p) {
    pred.hidden = false;
    const head = document.createElement('div');
    head.className = 'ac-head';
    const title = document.createElement('span');
    title.className = 'ac-title';
    title.textContent = '预测 · ' + p.title;
    head.appendChild(title);
    if (p.guideGroup) {
      const ref = document.createElement('button');
      ref.type = 'button';
      ref.className = 'h3pi-pred-ref';
      ref.dataset.predRef = p.guideGroup;
      ref.textContent = '参照表';
      ref.title = '打开中英双语参照表';
      head.appendChild(ref);
    }
    const desc = document.createElement('div');
    desc.className = 'h3pi-pred-desc';
    if (p.desc) desc.textContent = p.desc;
    const list = document.createElement('div');
    list.className = 'ac-list';
    list.setAttribute('role', 'listbox');
    let lastGroup = null;
    const items = p.items || [];
    items.forEach((it, i) => {
      if (it.group && it.group !== lastGroup) {
        const g = document.createElement('div');
        g.className = 'ac-group';
        g.textContent = it.group;
        list.appendChild(g);
        lastGroup = it.group;
      }
      const row = document.createElement('div');
      row.className = 'ac-item' + (i === state.predIndex ? ' active' : '');
      row.id = 'h3pi-pred-item-' + i;
      row.setAttribute('role', 'option');
      row.dataset.index = String(i);
      const ic = document.createElement('span');
      ic.className = 'ac-ico';
      if (it.thumb) {
        const img = document.createElement('img');
        img.src = it.thumb;
        img.alt = '';
        ic.appendChild(img);
      } else {
        ic.innerHTML = icon(it.icon || 'spark');
      }
      row.appendChild(ic);
      const main = document.createElement('span');
      main.className = 'ac-main';
      const lab = document.createElement('span');
      lab.className = 'ac-label';
      lab.textContent = it.label;
      main.appendChild(lab);
      if (it.sub) {
        const sub = document.createElement('span');
        sub.className = 'ac-sub';
        sub.textContent = it.sub;
        sub.title = it.sub;
        main.appendChild(sub);
      }
      row.appendChild(main);
      list.appendChild(row);
    });
    const foot = document.createElement('div');
    foot.className = 'ac-foot';
    foot.innerHTML = '<kbd>Tab</kbd><span>接受</span><kbd>↑</kbd><kbd>↓</kbd><span>切换</span><kbd>Esc</kbd><span>忽略</span><span class="ac-foot-note">仅建议 · 继续输入自动重算</span>';
    pred.replaceChildren(head, p.desc ? desc : document.createTextNode(''), list, foot);
    updatePredActive();
    positionPrediction();
    predPositionLoop();
  }

  function cyclePrediction(dir) {
    const p = state.pred;
    if (!p || !p.items || !p.items.length) return;
    state.predIndex = (state.predIndex + dir + p.items.length) % p.items.length;
    updatePredActive();
  }

  function acceptPrediction() {
    const p = state.pred;
    if (!p || !p.items || !p.items.length) return;
    const it = p.items[state.predIndex] || p.items[0];
    if (!it) return;
    const start = p.start != null ? p.start : state.predPos;
    const end = p.end != null ? p.end : state.predPos;
    const insert = it.insert || '';
    const caretRel = it.caret == null ? insert.length : it.caret;
    const s = start + (it.selectStart != null ? it.selectStart : caretRel);
    const e = start + (it.selectEnd != null ? it.selectEnd : caretRel);
    state.predDismissKey = null;
    hidePrediction();
    replaceRange(start, end, insert, s, e);
    refreshContext();
  }

  function predItemsSig(p) {
    let s = p.type + '|' + (p.title || '') + '|' + (p.desc || '') + '|' + (p.guideGroup || '');
    for (const it of (p.items || [])) {
      s += '\u0001' + (it.label || '') + '\u0002' + (it.insert || '') + '\u0002' + (it.caret == null ? '' : it.caret) + '\u0002' + (it.sub || '') + '\u0002' + (it.group || '') + '\u0002' + (it.thumb || '');
    }
    return s;
  }

  function predExtra() {
    try {
      const p = opts.params && typeof opts.params.get === 'function' ? opts.params.get() : null;
      return { duration: p ? p.duration : undefined };
    } catch (e) { return {}; }
  }

  function refreshPrediction() {
    if (state.destroyed || state.composing || state.applying) { hidePrediction(); return; }
    if (document.activeElement !== editor) { hidePrediction(); return; }
    if (app.dataset.guide === 'open') { hidePrediction(); return; }
    if (state.context && !menu.hidden) { hidePrediction(); return; }
    const s = editor.selectionStart, e = editor.selectionEnd;
    if (s == null || s !== e) { hidePrediction(); return; }
    let p = null;
    try { p = getPrediction(editor.value, s, state.media, predExtra()); } catch (err) { console.error('[H3Editor] predict', err); p = null; }
    if (!p || !p.items || !p.items.length) { hidePrediction(); return; }
    const sig = predItemsSig(p);
    const dismissKey = sig + '@' + (p.start != null ? p.start : s) + ':' + (p.end != null ? p.end : s);
    if (state.predDismissKey && dismissKey !== state.predDismissKey) state.predDismissKey = null;
    if (dismissKey === state.predDismissKey) { if (!pred.hidden) hidePrediction(); return; }
    p.key = dismissKey;
    // Same suggestion list as the one already on screen (e.g. only the typed prefix
    // or the replacement range advanced): keep the popup as-is, do not rebuild it.
    if (state.pred && !pred.hidden && state.predSig === sig) {
      state.pred = p;
      state.predPos = s;
      positionPrediction();
      return;
    }
    // First appearance (popup currently hidden): wait for a short pause so a popup
    // triggered at a typing boundary does not flash for a single keystroke.
    // An already-visible popup still updates immediately.
    if (pred.hidden) {
      cancelPredShow();
      state.predPending = { p, sig, dismissKey, s };
      predShowTimer = setTimeout(() => { predShowTimer = 0; flushPredPending(); }, PRED_SHOW_DELAY);
      return;
    }
    state.pred = p;
    state.predSig = sig;
    state.predKey = dismissKey;
    state.predPos = s;
    state.predIndex = 0;
    renderPrediction(p);
  }

  function schedulePrediction() {
    if (state.destroyed) return;
    if (state.predSced) cancelAnimationFrame(state.predSced);
    state.predSced = requestAnimationFrame(() => {
      state.predSced = 0;
      refreshPrediction();
    });
  }

  function closeMenu() {
    state.context = null;
    state.menuSig = '';
    menu.hidden = true;
    menu.replaceChildren();
    cancelAnimationFrame(state.rafId);
    state.rafId = 0;
  }

  function ctxSignature(ctx) {
    // Deliberately excludes start/end: while typing a word the caret moves but
    // the candidate list is often unchanged, so the panel must not be rebuilt
    // on every key (refreshContext still updates state.context/position).
    let s = ctx.type + '|' + (ctx.title || '') + '|' + (ctx.hint || '') + '|' + (ctx.emptyText || '') + '|' + (ctx.bracket ? 'b' : '');
    for (const it of (ctx.items || [])) {
      s += '\u0001' + (it.label || '') + '\u0002' + (it.insert || '') + '\u0002' + (it.caret == null ? '' : it.caret) + '\u0002' + (it.sub || '') + '\u0002' + (it.meta || '') + '\u0002' + (it.group || '');
    }
    return s;
  }

  function refreshContext() {
    try {
      if (state.destroyed || state.composing || state.applying) return;
      if (document.activeElement !== editor) { closeMenu(); return; }
      if (editor.selectionStart !== editor.selectionEnd) { closeMenu(); return; }
      let ctx = null;
      try { ctx = getContext(editor.value, editor.selectionStart, state.media); } catch (e) { console.error(e); ctx = null; }
      if (!ctx || (ctx.items.length === 0 && !ctx.emptyText)) { closeMenu(); return; }
      const sig = ctxSignature(ctx);
      if (!menu.hidden && state.menuSig === sig) { state.context = ctx; positionMenu(); return; }
      state.context = ctx;
      state.menuSig = sig;
      state.activeIndex = 0;
      renderMenu();
    } finally {
      schedulePrediction();
    }
  }

  /* ---------- insert text (keeps native undo stack) ---------- */
  function replaceRange(start, end, insert, selStart, selEnd) {
    const ta = editor;
    ta.focus();
    ta.setSelectionRange(start, end);
    state.applying = true;
    let ok = false;
    try { ok = document.execCommand('insertText', false, insert); } catch (e) { ok = false; }
    if (!ok) {
      ta.setRangeText(insert, start, end, 'end');
      ta.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: insert }));
    }
    state.applying = false;
    const s = selStart == null ? start + insert.length : selStart;
    const e = selEnd == null ? s : selEnd;
    ta.setSelectionRange(s, e);
    closeMenu();
    onTextChanged();
  }

  function applyItem(item) {
    const ctx = state.context;
    if (!ctx) return;

    let insert = item.insert;
    const selStartRel = item.selectStart;
    const selEndRel = item.selectEnd;
    let caretRel = item.caret == null ? insert.length : item.caret;

    if (ctx.type === 'section' && item.sectionId) {
      const nextCh = editor.value[ctx.end];
      if (nextCh !== '\n') insert = insert + '\n';
      caretRel = insert.length;
    }
    const s = ctx.start + (selStartRel != null ? selStartRel : caretRel);
    const e = ctx.start + (selEndRel != null ? selEndRel : caretRel);
    replaceRange(ctx.start, ctx.end, insert, s, e);
  }

  /* ---------- reference media strip (mirror of the downstream H3 node) ---------- */
  state.media = [];
  state.snapshot = null;
  state.tileItems = new Map(); // "group:slot" -> item
  state.suppressClick = false;

  const COUNTER_GROUPS = { picture: 'images', video: 'videos', videoAudio: 'videoAudios', audio: 'audios' };

  function safeMediaCall(name, ...args) {
    try {
      const ctl = opts.media;
      if (!ctl || typeof ctl[name] !== 'function') return { ok: false, reason: '未连接参考素材同步器（host 未提供 media 控制器）' };
      const res = ctl[name](...args);
      if (res && typeof res === 'object') return res;
      return { ok: res !== false };
    } catch (e) {
      console.error('[H3Editor] media.' + name, e);
      return { ok: false, reason: String((e && e.message) || e) };
    }
  }

  function applySnapshot(snap) {
    if (state.destroyed) return;
    if (snap && snap === state.snapshotApplied) return;
    state.snapshotApplied = snap || null;
    const linked = !!(snap && snap.linked && snap.groups);
    state.snapshot = linked ? snap : null;
    const items = linked && Array.isArray(snap.items) ? snap.items.slice() : [];
    state.media = items;
    state.tileItems = new Map();
    for (const it of items) if (it && it.group != null && it.slot != null) state.tileItems.set(it.group + ':' + it.slot, it);
    renderMedia();
    lastStructureKey = '';
    refreshStructureIfChanged();
    updateUsageUI();
    schedulePrediction();
  }

  function makeTile(groupKey, slotIdx, slot, gdef) {
    if (!slot) {
      const empty = document.createElement('div');
      empty.className = 'h3pi-slot is-empty';
      empty.dataset.group = groupKey;
      empty.dataset.slot = String(slotIdx);
      empty.title = '空槽位 ' + gdef.title + '（第 ' + (slotIdx + 1) + ' 位）：在「MiniMax H3 参考转视频」节点把这一路接上素材，这里会自动出现';
      empty.innerHTML = icon(gdef.icon) + '<span class="h3pi-slot-idx">' + (slotIdx + 1) + '</span>';
      return empty;
    }
    const unpaired = !!slot.unpaired;
    const tile = document.createElement('div');
    tile.className = 'h3pi-slot is-filled k-' + (unpaired ? 'unpaired' : gdef.slotKind);
    tile.dataset.group = groupKey;
    tile.dataset.slot = String(slotIdx);
    tile.dataset.tag = slot.tag || '';
    const tip = [];
    tip.push((unpaired ? '未配对音轨 ' : '槽位 ') + slot.inputName + '（第 ' + (slotIdx + 1) + ' 位）');
    if (slot.srcType || slot.fileName) {
      tip.push('来源：' + [slot.srcType, slot.fileName || slot.name].filter(Boolean).join(' · '));
    }
    if (unpaired) {
      tip.push('没有同号视频 ref_video_' + slotIdx + ' 配对，H3 不会使用这条音轨');
      tip.push('连点两次右上角 ✕ 可断开');
    } else {
      tip.push('点击插入 ' + slot.tag);
      tip.push('按住拖到另一张素材上调整顺序');
      tip.push('连点两次右上角 ✕ 断开这个槽位（会断开参考转视频节点上的连线）');
    }
    tile.title = tip.join('\n');

    const thumb = document.createElement('div');
    thumb.className = 'h3pi-slot-thumb';
    if (slot.thumbUrl && !unpaired) {
      const img = new Image();
      img.src = slot.thumbUrl;
      img.alt = slot.fileName || slot.name || '';
      img.draggable = false;
      img.addEventListener('error', () => { try { img.remove(); } catch (e) {} thumb.innerHTML = icon(gdef.icon); }, { signal: ac.signal });
      thumb.appendChild(img);
    } else {
      thumb.innerHTML = icon(gdef.icon);
    }
    tile.appendChild(thumb);

    const tagEl = document.createElement('span');
    tagEl.className = 'h3pi-slot-tag';
    tagEl.textContent = unpaired ? '未配对' : (slot.tag || '');
    tile.appendChild(tagEl);

    const usedDot = document.createElement('span');
    usedDot.className = 'h3pi-slot-used';
    tile.appendChild(usedDot);

    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'h3pi-slot-x';
    x.dataset.act = 'disconnect';
    x.title = unpaired ? '断开这条未配对的音轨（点两次确认）' : '断开 ' + slot.inputName + '（点两次确认）';
    x.innerHTML = '<span class="btn-label">✕</span>';
    tile.appendChild(x);
    return tile;
  }

  function renderMedia() {
    const snap = state.snapshot;
    mediaBody.innerHTML = '';
    if (!snap) {
      mediaPill.textContent = '图0 视0 音0';
      mediaPill.title = '还没有同步到参考素材';
      mediaNote.textContent = '未检测到下游参考转视频节点';
      for (const k of Object.keys(COUNTER_GROUPS)) setCounter(k, 0, 0);
      const un = document.createElement('div');
      un.className = 'h3pi-media-unlinked';
      un.innerHTML = icon('info') + '<div><b>还没有同步到参考素材</b>' + UNLINKED_HINT + '</div>';
      mediaBody.appendChild(un);
      mediaHint.hidden = true;
      return;
    }
    const lanes = [['images'], ['videos', 'videoAudios', 'audios']];
    for (const keys of lanes) {
      const lane = document.createElement('div');
      lane.className = 'h3pi-lane';
      for (const gk of keys) {
        const gdef = GROUP_BY_KEY[gk];
        const g = snap.groups[gk];
        if (!g) continue;
        const grp = document.createElement('div');
        grp.className = 'h3pi-slotgrp';
        grp.dataset.group = gk;
        grp.style.gridTemplateColumns = 'repeat(' + Math.max(1, g.max || 1) + ', minmax(0, 1fr))';
        for (let i = 0; i < (g.max || 0); i++) grp.appendChild(makeTile(gk, i, (g.slots && g.slots[i]) || null, gdef));
        lane.appendChild(grp);
      }
      mediaBody.appendChild(lane);
    }
    const c = snap.counts || {};
    for (const k of Object.keys(COUNTER_GROUPS)) {
      const g = snap.groups[COUNTER_GROUPS[k]];
      setCounter(k, c[k] || 0, g ? g.max : 0);
    }
    mediaPill.textContent = '图' + (c.picture || 0) + ' 视' + (c.video || 0) + ' 音' + (c.audio || 0);
    mediaPill.title = '图片 ' + (c.picture || 0) + '/' + (snap.groups.images ? snap.groups.images.max : 0)
      + ' · 视频 ' + (c.video || 0) + '/' + (snap.groups.videos ? snap.groups.videos.max : 0)
      + ' · 视频音轨 ' + (c.videoAudio || 0) + '/' + (snap.groups.videoAudios ? snap.groups.videoAudios.max : 0)
      + ' · 音频 ' + (c.audio || 0) + '/' + (snap.groups.audios ? snap.groups.audios.max : 0);
    mediaNote.textContent = '同步自下游「参考转视频」节点 #' + snap.h3NodeId;
    mediaHint.hidden = false;
    const maxOf = k => (snap.groups[k] ? snap.groups[k].max : 0);
    mediaHint.textContent = '上排 图片 1–' + maxOf('images') + ' · 下排 视频 1–' + maxOf('videos') + ' | 视频音轨 1–' + maxOf('videoAudios')
      + ' | 音频 1–' + maxOf('audios') + ' · 点击插入标签 · 拖到另一张上调整顺序 · 连点两次 ✕ 断开槽位';
    mediaHint.title = '素材槽位直接镜像下游 MiniMax H3 参考转视频节点的 ref_* 输入；断开 / 调整顺序会改动该节点的连线。';
  }

  function setCounter(key, n, max) {
    const el = q('[data-counter="' + key + '"]');
    if (!el) return;
    const b = el.querySelector('b');
    if (b) b.textContent = String(n);
    el.classList.toggle('full', max > 0 && n >= max);
    const maxEl = el.querySelector('em');
    if (maxEl) maxEl.textContent = '/' + max;
  }

  function updateUsageUI() {
    const text = editor.value;
    mediaBody.querySelectorAll('.h3pi-slot.is-filled').forEach(tile => {
      const it = state.tileItems.get(tile.dataset.group + ':' + tile.dataset.slot);
      if (!it || !it.tag || !it.n || !KIND_TAG[it.kind]) { tile.classList.remove('is-used'); return; }
      const used = countTagUsage(text, KIND_TAG[it.kind], it.n);
      tile.classList.toggle('is-used', used > 0);
      const dot = tile.querySelector('.h3pi-slot-used');
      if (dot) dot.title = used ? '正文已引用 ' + it.tag + ' ' + used + ' 次' : '正文还没引用 ' + it.tag;
    });
  }

  function handleDisconnectClick(btn) {
    const tile = btn.closest && btn.closest('.h3pi-slot');
    if (!tile) return;
    const key = tile.dataset.group + ':' + tile.dataset.slot;
    const it = state.tileItems.get(key);
    const label = it ? (it.tag || it.inputName || '该槽位') : '该槽位';
    armOrRun(btn, '确认', () => {
      const res = safeMediaCall('disconnect', tile.dataset.group, parseInt(tile.dataset.slot, 10));
      if (!res.ok) { toast(res.reason || '断开失败', 'warn', 4200); return; }
      toast('已断开 ' + label + '（参考转视频节点上的对应连线已断开，后面的素材会自动前移补位）', 'ok', 3600);
      refreshFromController();
    });
  }

  function refreshFromController() {
    try {
      const snap = opts.media && typeof opts.media.getSnapshot === 'function' ? opts.media.getSnapshot() : null;
      if (snap) applySnapshot(snap);
    } catch (e) { /* host may be torn down */ }
  }

  function insertAtCaret(text) {
    const ta = editor;
    const focused = document.activeElement === ta;
    const len = ta.value.length;
    let start, end;
    if (focused) { start = ta.selectionStart; end = ta.selectionEnd; }
    else if (state.savedSel) { start = state.savedSel.start; end = state.savedSel.end; }
    else { start = len; end = len; }
    if (start == null || start > len) start = len;
    if (end == null || end > len) end = len;
    if (end < start) end = start;
    let prefix = '';
    if (start === len && start > 0 && !/\s$/.test(ta.value)) prefix = ' ';
    const ins = prefix + text;
    const caret = start + ins.length;
    replaceRange(start, end, ins, caret, caret);
  }

  /* ---------- structure panel ---------- */
  let lastStructureKey = '';

  function renderStructure(text) {
    const a = analyzeText(text, state.media);
    modeBadge.className = 'h3pi-mode-badge';
    if (a.mode === 'ref') { modeBadge.textContent = 'Ref2VA 六段式'; modeBadge.classList.add('ref'); }
    else if (a.mode === 'base') { modeBadge.textContent = '基础三字段'; modeBadge.classList.add('base'); }
    else { modeBadge.textContent = '未识别'; }

    const structWarns = a.warnings.filter(w => w.kind === 'structure');
    const missingCount = a.states.filter(s => !s.present).length;
    const orderBad = a.states.some(s => s.state === 'order');
    structPill.className = 'h3pi-pill';
    if (a.mode === 'none') {
      structPill.textContent = a.hasText ? '未识别' : '待填写';
      structPill.title = '还没有检测到段落骨架';
    } else if (!structWarns.length) {
      structPill.textContent = '完整';
      structPill.classList.add('ok');
      structPill.title = (a.mode === 'ref' ? '六段式' : '基础三字段') + '段落齐全、顺序正确';
    } else {
      structPill.textContent = missingCount ? ('缺 ' + missingCount) : (orderBad ? '顺序' : '需调整');
      structPill.classList.add('warn');
      structPill.title = structWarns.map(w => w.text).join('\n');
    }

    // checklist
    checklistEl.innerHTML = '';
    if (a.mode === 'none') {
      const tip = document.createElement('div');
      tip.className = 'h3pi-struct-empty';
      tip.textContent = a.hasText
        ? '还没有检测到段落标题。六段式请以 subject_definitions: 开头；也可以在编辑区输入段名前缀（如 sub）触发补全，或点击上方「六段骨架」。'
        : '开始输入后，这里会实时检查六段式标题、顺序与素材引用。也可以先点击上方「六段骨架」。';
      checklistEl.appendChild(tip);
    } else {
      a.states.forEach(st => {
        const def = SECTION_MAP[st.id];
        const row = document.createElement('div');
        row.className = 'h3pi-chk-row ' + (st.state === 'ok' ? 'ok' : st.state === 'order' ? 'order' : 'miss');
        row.title = def ? def.hint : '';
        const ic = document.createElement('span');
        ic.className = 'h3pi-chk-ico';
        ic.innerHTML = icon(st.state === 'ok' ? 'check' : st.state === 'order' ? 'alert' : 'circle');
        const code = document.createElement('span');
        code.className = 'h3pi-chk-code';
        code.textContent = st.id + ':';
        const hint = document.createElement('span');
        hint.className = 'h3pi-chk-hint';
        hint.textContent = def ? def.hint : '';
        const stEl = document.createElement('span');
        stEl.className = 'h3pi-chk-state';
        stEl.textContent = st.state === 'ok' ? (st.count > 1 ? '出现 ' + st.count + ' 次' : '已出现') : st.state === 'order' ? '顺序靠后' : '缺失';
        row.appendChild(ic);
        row.appendChild(code);
        row.appendChild(hint);
        row.appendChild(stEl);
        checklistEl.appendChild(row);
      });
    }

    // warnings
    warningsEl.innerHTML = '';
    const list = a.warnings.slice();
    if (a.mode !== 'none' && !structWarns.length) {
      list.unshift({ level: 'ok', kind: 'structure', text: (a.mode === 'ref' ? '六段式段落齐全、顺序正确' : '基础三字段齐全、顺序正确') });
    }
    list.forEach(w => {
      const row = document.createElement('div');
      row.className = 'h3pi-warn-row ' + w.level;
      const ic = document.createElement('span');
      ic.className = 'h3pi-warn-ic';
      ic.innerHTML = icon(w.level === 'ok' ? 'check' : 'alert');
      const span = document.createElement('span');
      span.textContent = w.text;
      row.appendChild(ic);
      row.appendChild(span);
      warningsEl.appendChild(row);
    });

    // tag stats
    statsEl.innerHTML = '';
    const chips = [
      ['Subject', a.counts.subject.tags, a.counts.subject.tags ? '最大 ' + a.counts.subject.max : ''],
      ['Picture', a.counts.picture.tags, ''],
      ['Video', a.counts.video.tags, ''],
      ['Audio', a.counts.audio.tags, ''],
      ['(S)', a.counts.speakers.tags, ''],
      ['Shot', a.counts.shots.tags, '']
    ];
    chips.forEach(([name, n, extra]) => {
      const c = document.createElement('span');
      c.className = 'h3pi-stat' + (n === 0 ? ' zero' : '');
      c.innerHTML = esc(name) + ' <b>' + n + '</b>' + (extra ? ' · ' + esc(extra) : '');
      statsEl.appendChild(c);
    });
  }

  function refreshStructureIfChanged() {
    const a = analyzeText(editor.value, state.media);
    const key = JSON.stringify([a.mode, a.states.map(s => s.state + s.count), a.warnings, a.counts, state.media.map(m => m.kind + m.n + ':' + m.id).join(',')]);
    if (key === lastStructureKey) return;
    lastStructureKey = key;
    renderStructure(editor.value);
  }

  /* ---------- unified change entry ---------- */
  function onTextChanged() {
    renderBackdrop();
    updateFoot();
    updateUsageUI();
    refreshStructureIfChanged();
    try { opts.onTextChange?.(editor.value); } catch (e) { console.error(e); }
    schedulePrediction();
  }

  /* ---------- toast helpers / skeleton buttons ---------- */
  function armOrRun(btn, armedLabel, action) {
    // Only one two-click-confirm action may be armed at a time, so clicking
    // two different ✕ / 清空 buttons cannot leave both waiting for confirmation.
    if (state.armedBtn && state.armedBtn !== btn) disarmButton(state.armedBtn);
    const lbl = btn.querySelector('.btn-label');
    if (btn.dataset.armed === '1') {
      disarmButton(btn);
      action();
      return;
    }
    btn.dataset.armed = '1';
    state.armedBtn = btn;
    if (lbl) { btn.dataset.orig = lbl.textContent; lbl.textContent = armedLabel; }
    btn.classList.add('armed');
    const timer = setTimeout(() => {
      state.armedTimers.delete(timer);
      disarmButton(btn);
    }, 3200);
    state.armedTimers.set(btn, timer);
  }

  function pureSkeletonKind(val) {
    const t = val.trim();
    if (t === SKELETON_SIX.trim()) return 'six';
    if (t === SKELETON_BASE.trim()) return 'base';
    return null;
  }

  // All headers present in order => the skeleton already exists (avoid false positives from stray words).
  function hasSkeleton(val, kind) {
    const hs = SKELETON_META[kind].headers;
    let i = 0;
    for (const raw of val.split('\n')) {
      if (raw.trim() === hs[i]) i++;
      if (i === hs.length) return true;
    }
    return false;
  }

  function findHeaderPos(val, header) {
    let off = 0;
    for (const raw of val.split('\n')) {
      if (raw.trim() === header) return off + raw.indexOf(header);
      off += raw.length + 1;
    }
    return -1;
  }

  function disarmButton(btn) {
    if (!btn || btn.dataset.armed !== '1') return false;
    btn.dataset.armed = '0';
    btn.classList.remove('armed');
    const t = state.armedTimers.get(btn);
    if (t) { clearTimeout(t); state.armedTimers.delete(btn); }
    if (state.armedBtn === btn) state.armedBtn = null;
    const lbl = btn.querySelector('.btn-label');
    if (lbl && btn.dataset.orig) lbl.textContent = btn.dataset.orig;
    return true;
  }

  function placeCaretInText(pos) {
    const ta = editor;
    ta.focus();
    ta.setSelectionRange(pos, pos);
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 21;
    const line = ta.value.slice(0, pos).split('\n').length - 1;
    const y = line * lh;
    if (y < ta.scrollTop) ta.scrollTop = Math.max(0, y - lh);
    else if (y > ta.scrollTop + ta.clientHeight - lh * 2) ta.scrollTop = Math.max(0, y - ta.clientHeight + lh * 3);
    backdrop.scrollTop = ta.scrollTop;
    backdrop.scrollLeft = ta.scrollLeft;
    closeMenu();
  }

  function insertSkeleton(kind) {
    const meta = SKELETON_META[kind];
    const other = kind === 'six' ? 'base' : 'six';
    const otherMeta = SKELETON_META[other];
    const btn = kind === 'six' ? btnSix : btnBase;
    const ta = editor;
    const val = ta.value;
    const firstHeader = meta.headers[0];
    const caretInBlock = firstHeader.length + 1; // caret sits on the blank line under the first heading
    const wasArmed = disarmButton(btn);

    const switchTo = (msg) => {
      replaceRange(0, ta.value.length, meta.block, caretInBlock, caretInBlock);
      ta.scrollTop = 0;
      backdrop.scrollTop = 0;
      toast(msg, 'ok');
    };

    // 1) empty text: insert chosen skeleton
    if (val.trim() === '') {
      replaceRange(0, val.length, meta.block, caretInBlock, caretInBlock);
      ta.scrollTop = 0;
      toast('已插入' + meta.label + '（空模板，可直接开始填写）', 'ok');
      return;
    }

    // 2) whole text is exactly one empty skeleton: treat buttons as a mode switch
    const pure = pureSkeletonKind(val);
    if (pure) {
      if (pure === kind) {
        placeCaretInText(caretInBlock);
        toast('当前已是' + meta.label + '；点另一个骨架按钮可直接切换', 'info');
        return;
      }
      switchTo('已从' + otherMeta.label + '切换为' + meta.label + '（空模板；Ctrl+Z 可撤销）');
      return;
    }

    // 3) target skeleton already present: never stack duplicates; jump to its first heading
    if (hasSkeleton(val, kind)) {
      const pos = findHeaderPos(val, firstHeader);
      if (pos >= 0) placeCaretInText(Math.min(val.length, pos + firstHeader.length + 1));
      toast('正文里已有' + meta.label + '标题，未重复插入', 'info');
      return;
    }

    // 4) the other skeleton exists and already has content: do not append; confirm before replacing
    if (hasSkeleton(val, other)) {
      if (wasArmed) {
        switchTo('已清空原' + otherMeta.label + '内容并切换为' + meta.label + '（Ctrl+Z 可撤销）');
        return;
      }
      armOrRun(btn, '再点一次切换骨架', () => {});
      toast('当前文本是' + otherMeta.label + '（或已写入内容）。再点一次「' + meta.label + '」才会清空原内容并切换，Ctrl+Z 可撤销', 'warn', 3800);
      return;
    }

    // 5) plain text: keep old behavior, insert an empty template at the caret without touching existing text
    const focused = document.activeElement === ta;
    const start = focused ? ta.selectionStart : val.length;
    const end = focused ? ta.selectionEnd : val.length;
    const before = val.slice(0, start);
    const after = val.slice(end);
    let prefix = '';
    if (before.endsWith('\n\n')) prefix = '';
    else if (before.endsWith('\n')) prefix = '\n';
    else prefix = '\n\n';
    const suffix = (after.length && !after.startsWith('\n')) ? '\n' : '';
    const insert = prefix + meta.block + suffix;
    const caret = start + prefix.length + caretInBlock;
    replaceRange(start, end, insert, caret, caret);
    toast('已插入' + meta.label + '（空模板，未改动已有文本）', 'ok');
  }

  function clearText() {
    if (editor.value === '') { toast('编辑器已经是空的', 'info'); return; }
    const run = () => {
      replaceRange(0, editor.value.length, '', 0, 0);
      toast('已清空提示词文本（素材区保留）', 'ok');
    };
    armOrRun(btnClear, '再点一次确认清空', run);
  }

  async function copyAll() {
    const t = editor.value;
    if (!t) { toast('没有可复制的内容', 'info'); return; }
    let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (e) { ok = false; }
    if (!ok) {
      const prevFocus = document.activeElement;
      const hadEditorSel = prevFocus === editor;
      const selStart = hadEditorSel ? editor.selectionStart : 0;
      const selEnd = hadEditorSel ? editor.selectionEnd : 0;
      try {
        editor.focus();
        editor.select();
        ok = document.execCommand('copy');
      } catch (e) { ok = false; }
      try {
        if (hadEditorSel) editor.setSelectionRange(selStart, selEnd);
        else if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
      } catch (e) {}
    }
    toast(ok ? '已复制全文（' + t.length + ' 字符）' : '复制失败，请手动 Ctrl+C', ok ? 'ok' : 'warn');
  }

  /* ---------- editor events ---------- */
  editor.addEventListener('input', (e) => {
    if (state.applying) return;
    if (state.composing || (e && e.isComposing)) {
      // IME composition: the textarea keeps showing its own text (native IME).
      // Only refresh the decoration bands; menus / predictions stay closed.
      renderBackdrop();
      return;
    }
    onTextChanged();
    if (e && typeof e.inputType === 'string' && e.inputType.indexOf('history') === 0) { closeMenu(); schedulePrediction(); return; }
    refreshContext();
  }, sig);
  editor.addEventListener('scroll', () => {
    backdrop.scrollTop = editor.scrollTop;
    backdrop.scrollLeft = editor.scrollLeft;
    syncHlPos();
    if (state.context) positionMenu();
    if (state.pred && !pred.hidden) positionPrediction();
  }, sig);
  editor.addEventListener('keydown', (e) => {
    if (e.isComposing || state.composing) return;
    const open = !!state.context && !menu.hidden;
    if (open) {
      const items = (state.context.items || []);
      if (e.key === 'ArrowDown') {
        e.preventDefault(); e.stopPropagation();
        if (items.length) { state.activeIndex = (state.activeIndex + 1) % items.length; highlightActive(); }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        if (items.length) { state.activeIndex = (state.activeIndex - 1 + items.length) % items.length; highlightActive(); }
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault(); e.stopPropagation();
        const it = items[state.activeIndex];
        if (it) applyItem(it);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        closeMenu();
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) closeMenu();
      return;
    }
    // A quick Tab right after a trigger point accepts the pending prediction
    // instead of moving focus away.
    if (!open && e.key === 'Tab' && pred.hidden && state.predPending) flushPredPending();
    const pOpen = !open && !!state.pred && !pred.hidden;
    if (pOpen) {
      if (e.key === 'Tab') {
        e.preventDefault(); e.stopPropagation();
        acceptPrediction();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        cyclePrediction(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        state.predDismissKey = state.pred.key || null;
        hidePrediction();
        return;
      }
      if (e.key === 'Enter') { hidePrediction(); return; }
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) hidePrediction();
    }
  }, sig);
  editor.addEventListener('mousedown', () => {
    if (state.context) closeMenu();
    if (!pred.hidden) hidePrediction();
  }, sig);
  editor.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement !== editor) { closeMenu(); hidePrediction(); }
    }, 0);
  }, sig);
  editor.addEventListener('compositionstart', () => {
    state.composing = true;
    closeMenu();
    hidePrediction();
  }, sig);
  editor.addEventListener('compositionupdate', () => {
    if (!state.composing) return;
    renderBackdrop();
  }, sig);
  editor.addEventListener('compositionend', () => {
    state.composing = false;
    renderBackdrop();
    if (state.compScheduling) cancelAnimationFrame(state.compScheduling);
    state.compScheduling = requestAnimationFrame(() => {
      state.compScheduling = 0;
      if (state.destroyed || state.composing) return;
      onTextChanged();
      refreshContext();
    });
  }, sig);
  function onCaretMaybeMoved() { updatePos(); schedulePrediction(); }
  for (const ev of ['keyup', 'click', 'select', 'focus']) editor.addEventListener(ev, onCaretMaybeMoved, sig);
  document.addEventListener('selectionchange', () => {
    if (document.activeElement === editor) { updatePos(); schedulePrediction(); }
  }, sig);

  // Wheel inside the editor scrolls the text instead of reaching the canvas overlay.
  // Wheel inside the textarea scrolls the prompt when it can; when the prompt
  // fits or is already at the edge in that direction the event bubbles up to
  // the host, which forwards it to the canvas so the node area always zooms.
  editor.addEventListener('wheel', (e) => {
    const canScroll = editor.scrollHeight > editor.clientHeight + 1;
    if (canScroll) {
      const dy = e.deltaY;
      const atTop = editor.scrollTop <= 0;
      const atBottom = editor.scrollTop + editor.clientHeight >= editor.scrollHeight - 1;
      if (!((dy < 0 && atTop) || (dy > 0 && atBottom))) {
        e.stopPropagation(); // textarea scrolls; keep the canvas from zooming
        return;
      }
    }
  }, { passive: false, signal: ac.signal });

  // Layout changes (node resized, panels toggled, fonts loaded) can change line
  // wrapping; repaint the decoration bands once per frame when that happens.
  if (typeof ResizeObserver === 'function') {
    try {
      state.bdRO = new ResizeObserver(() => scheduleBackdrop());
      state.bdRO.observe(editor);
    } catch (e) { state.bdRO = null; }
  }
  try {
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => scheduleBackdrop());
  } catch (e) {}

  /* ---------- menu mouse events ---------- */
  menu.addEventListener('mousedown', (e) => { e.preventDefault(); });
  menu.addEventListener('mousemove', (e) => {
    const row = e.target.closest && e.target.closest('.ac-item');
    if (!row) return;
    const idx = parseInt(row.dataset.index, 10);
    if (Number.isFinite(idx) && idx !== state.activeIndex) { state.activeIndex = idx; highlightActive(); }
  });
  menu.addEventListener('mousedown', (e) => {
    const row = e.target.closest && e.target.closest('.ac-item');
    if (!row) return;
    const idx = parseInt(row.dataset.index, 10);
    const ctx = state.context;
    if (!ctx || !ctx.items[idx]) return;
    state.activeIndex = idx;
    applyItem(ctx.items[idx]);
  });

  /* ---------- prediction popup mouse events ---------- */
  pred.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const ref = e.target.closest && e.target.closest('[data-pred-ref]');
    if (ref) {
      const gg = ref.dataset.predRef;
      hidePrediction();
      openGuide(gg);
      return;
    }
    const row = e.target.closest && e.target.closest('.ac-item');
    if (!row || !state.pred) return;
    const idx = parseInt(row.dataset.index, 10);
    if (Number.isFinite(idx) && state.pred.items[idx]) {
      state.predIndex = idx;
      acceptPrediction();
    }
  });
  pred.addEventListener('mousemove', (e) => {
    const row = e.target.closest && e.target.closest('.ac-item');
    if (!row || !state.pred) return;
    const idx = parseInt(row.dataset.index, 10);
    if (Number.isFinite(idx) && idx !== state.predIndex) {
      state.predIndex = idx;
      updatePredActive();
    }
  });

  /* ---------- toolbar ---------- */
  guideBody.addEventListener('mousedown', (e) => {
    // keep the textarea focused (and its caret intact) while clicking a glossary row
    if (e.target.closest && e.target.closest('[data-gloss]')) e.preventDefault();
  }, sig);
  app.addEventListener('click', (e) => {
    const exRow = e.target.closest && e.target.closest('[data-example]');
    if (exRow) { fillExample(exRow.dataset.example); schedulePrediction(); return; }
    const gloss = e.target.closest && e.target.closest('[data-gloss]');
    if (gloss && gloss._glossEntry) {
      const ins = glossaryInsertText(gloss._glossEntry);
      if (!ins) return;
      insertAtCaret(ins);
      const shown = String(ins).trim() || gloss._glossEntry.term;
      toast('已插入 ' + shown + '（光标处）', 'ok', 1700);
      return;
    }
    const btn = e.target.closest && e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'skel-six') insertSkeleton('six');
    else if (act === 'skel-base') insertSkeleton('base');
    else if (act === 'toggle-examples') setExamplesOpen(app.dataset.examples !== 'open');
    else if (act === 'toggle-media') togglePanel('media');
    else if (act === 'toggle-structure') togglePanel('structure');
    else if (act === 'toggle-guide') togglePanel('guide');
    else if (act === 'open-guide') { setExamplesOpen(false); openGuide(state.tipGroup); }
    else if (act === 'copy') copyAll();
    else if (act === 'clear') clearText();
    schedulePrediction();
  }, sig);
  document.addEventListener('mousedown', (e) => {
    if (app.dataset.examples !== 'open') return;
    const t = e.target;
    if (t && t.closest && (t.closest('.h3pi-examples') || t.closest('[data-act="toggle-examples"]'))) return;
    setExamplesOpen(false);
  }, sig);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && app.dataset.examples === 'open') setExamplesOpen(false);
  }, sig);

  /* ---------- media strip events ---------- */
  let drag = null;

  function computeMoveOrder(present, fromPos, targetPos, after) {
    const arr = present.slice();
    const moved = arr.splice(fromPos, 1)[0];
    const tIdx = targetPos - (fromPos < targetPos ? 1 : 0);
    const ins = Math.max(0, Math.min(arr.length, tIdx + (after ? 1 : 0)));
    arr.splice(ins, 0, moved);
    return arr;
  }

  function clearDropMarks() {
    if (drag && drag.overTile) drag.overTile.classList.remove('drop-before', 'drop-after');
    if (drag) drag.overTile = null;
  }
  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.tile) {
      d.tile.classList.remove('is-dragging');
      if (d.pointerId != null && d.tile.hasPointerCapture && d.tile.hasPointerCapture(d.pointerId)) {
        try { d.tile.releasePointerCapture(d.pointerId); } catch (e) {}
      }
    }
    if (d.overTile) d.overTile.classList.remove('drop-before', 'drop-after');
    app.classList.remove('is-dragging-tile');
  }
  function tileFromPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    const tile = el && el.closest ? el.closest('.h3pi-slot.is-filled') : null;
    return tile && mediaBody.contains(tile) ? tile : null;
  }

  mediaBody.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    const tile = e.target.closest && e.target.closest('.h3pi-slot.is-filled');
    if (!tile || e.target.closest('[data-act]')) return;
    const snap = state.snapshot;
    const group = tile.dataset.group;
    const g = snap && snap.groups && snap.groups[group];
    if (!g || !Array.isArray(g.slots)) return;
    const fromSlot = parseInt(tile.dataset.slot, 10);
    const present = [];
    g.slots.forEach((sl, i) => { if (sl) present.push(i); });
    const fromPos = present.indexOf(fromSlot);
    if (fromPos < 0) return;
    drag = { tile, group, fromPos, present, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, active: false, overTile: null, overPos: -1, after: false };
    try { tile.setPointerCapture(e.pointerId); } catch (err) {}
  }, sig);

  mediaBody.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      const dist = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
      if (dist < 5) return;
      drag.active = true;
      drag.tile.classList.add('is-dragging');
      app.classList.add('is-dragging-tile');
      closeMenu();
    }
    clearDropMarks();
    const t = tileFromPoint(e.clientX, e.clientY);
    if (!t || t === drag.tile || t.dataset.group !== drag.group) return;
    const targetSlot = parseInt(t.dataset.slot, 10);
    const targetPos = drag.present.indexOf(targetSlot);
    if (targetPos < 0) return;
    const r = t.getBoundingClientRect();
    drag.after = e.clientX > r.left + r.width / 2;
    drag.overTile = t;
    drag.overPos = targetPos;
    t.classList.add(drag.after ? 'drop-after' : 'drop-before');
  }, sig);

  mediaBody.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    const moved = d.active;
    const overTile = d.overTile;
    const overPos = d.overPos;
    const after = d.after;
    const srcTag = d.tile.dataset.tag || '素材';
    const srcSlot = parseInt(d.tile.dataset.slot, 10);
    const group = d.group;
    const present = d.present;
    const fromPos = d.fromPos;
    endDrag();
    if (!moved) return; // plain click: handled by the click listener below
    e.preventDefault();
    state.suppressClick = true;
    setTimeout(() => { state.suppressClick = false; }, 0);
    if (!overTile || state.destroyed) return;
    const order = computeMoveOrder(present, fromPos, overPos, after);
    if (order.join(',') === present.join(',')) return;
    const res = safeMediaCall('reorder', group, order);
    if (!res.ok) { toast(res.reason || '无法调整顺序', 'warn', 4600); return; }
    const newPos = order.indexOf(srcSlot);
    toast('已调整顺序：' + srcTag + ' 现在位于第 ' + (newPos + 1) + ' 位（参考转视频节点连线已同步）', 'ok', 3400);
    refreshFromController();
  }, sig);

  mediaBody.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.pointerId) endDrag(); }, sig);
  mediaBody.addEventListener('lostpointercapture', (e) => { if (drag && e.pointerId === drag.pointerId) endDrag(); }, sig);

  mediaBody.addEventListener('click', (e) => {
    if (state.suppressClick) { state.suppressClick = false; return; }
    const x = e.target.closest && e.target.closest('[data-act="disconnect"]');
    if (x) { handleDisconnectClick(x); return; }
    const tile = e.target.closest && e.target.closest('.h3pi-slot.is-filled');
    if (!tile) return;
    const it = state.tileItems.get(tile.dataset.group + ':' + tile.dataset.slot);
    if (it && it.tag) insertAtCaret(it.tag + ' ');
  }, sig);

  /* ---------- external text API ---------- */
  function setText(text) {
    const t = typeof text === 'string' ? text : '';
    if (state.destroyed) return;
    if (editor.value !== t) editor.value = t;
    state.composing = false;
    if (state.compScheduling) { cancelAnimationFrame(state.compScheduling); state.compScheduling = 0; }
    if (state.predSced) { cancelAnimationFrame(state.predSced); state.predSced = 0; }
    if (state.predRaf) { cancelAnimationFrame(state.predRaf); state.predRaf = 0; }
    hidePrediction();
    closeMenu();
    editor.scrollTop = 0;
    backdrop.scrollTop = 0;
    lastStructureKey = '';
    renderBackdrop();
    updateFoot();
    updateUsageUI();
    refreshStructureIfChanged();
  }
  function getText() { return editor.value; }

  /* ---------- init ---------- */
  renderGuide();
  syncParams();
  setText(opts.initialText);

  if (opts.media && typeof opts.media.subscribe === 'function') {
    try {
      const unsub = opts.media.subscribe(snap => applySnapshot(snap));
      if (typeof unsub === 'function') state.unsubMedia = unsub;
    } catch (e) { console.error('[H3Editor] media.subscribe', e); }
  }
  let firstSnap = null;
  try { firstSnap = opts.media && typeof opts.media.getSnapshot === 'function' ? opts.media.getSnapshot() : null; } catch (e) { firstSnap = null; }
  applySnapshot(firstSnap);

  function destroy() {
    if (state.destroyed) return;
    state.destroyed = true;
    if (state.armedBtn) disarmButton(state.armedBtn);
    for (const t of state.armedTimers.values()) clearTimeout(t);
    state.armedTimers.clear();
    for (const t of state.toastTimers) clearTimeout(t);
    state.toastTimers.clear();
    try {
      for (const el of toastRoot.querySelectorAll('[data-owner="' + toastOwner + '"]')) el.remove();
    } catch (e) {}
    cancelPredShow();
    cancelAnimationFrame(state.rafId);
    state.rafId = 0;
    if (state.compScheduling) { cancelAnimationFrame(state.compScheduling); state.compScheduling = 0; }
    if (state.predSced) { cancelAnimationFrame(state.predSced); state.predSced = 0; }
    if (state.predRaf) { cancelAnimationFrame(state.predRaf); state.predRaf = 0; }
    if (bdRaf) { cancelAnimationFrame(bdRaf); bdRaf = 0; }
    if (state.bdRO) { try { state.bdRO.disconnect(); } catch (e) {} state.bdRO = null; }
    try { if (caretMirror) caretMirror.remove(); } catch (e) {}
    caretMirror = null; caretMarker = null;
    try { ac.abort(); } catch (e) {}
    endDrag();
    try { if (typeof state.unsubMedia === 'function') state.unsubMedia(); } catch (e) {}
    state.unsubMedia = null;
    try { menu.remove(); } catch (e) {}
    try { pred.remove(); } catch (e) {}
    try { app.remove(); } catch (e) {}
  }

  return {
    root: app,
    editor,
    getText,
    setText,
    focus: () => { try { editor.focus(); } catch (e) {} },
    isPanelOpen,
    setPanelOpen,
    togglePanel,
    refreshAll() { refreshFromController(); lastStructureKey = ''; renderBackdrop(); updateFoot(); updateUsageUI(); refreshStructureIfChanged(); syncParams(); },
    syncParams,
    getMediaCount: () => state.media.length,
    destroy
  };
}
