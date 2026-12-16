// KIRO wheel of fortune: admin settings view (frontend host API v1).
const API = "/api/admin/kiro-wheel";

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const KINDS = {
  nothing: "Без выигрыша",
  days: "Дни подписки",
  traffic: "Трафик (ГБ)",
  premium: "Premium-трафик (сразу, только платным с Premium)",
  balance: "Деньги на баланс (₽)",
  discount: "Скидка % (промокод)",
  gift_code: "Подарочный код (дни)",
  manual: "Ручной приз (выдаёт админ)",
};

const ERRORS = {
  invalid_banner: "Проверьте параметры баннера",
  invalid_title: "Укажите название (до 80 символов)",
  invalid_days: "Дни: от 1 до 365",
  invalid_gb: "ГБ: от 0.1 до 10000",
  invalid_rub: "Сумма: от 1 до 100000 ₽",
  invalid_percent: "Скидка: от 1 до 99%",
  invalid_valid_days: "Срок действия кода: 1–365 дней",
  invalid_weight: "Вес: целое число от 0",
  invalid_stock: "Остаток: пусто или число от 0",
  image_too_large: "Картинка больше 1 МБ",
  unsupported_image: "Нужен PNG, JPEG, WEBP или GIF",
  user_not_found: "Пользователь не найден",
  forbidden: "Нет прав администратора",
  csrf_failed: "Сессия устарела, обновите страницу",
  invalid_audience: "Некорректная аудитория приза",
  audience_empty: "Выберите хотя бы одну категорию игроков, которым доступен приз",
  audience_segment_unsupported: "Эта категория не подходит для выбранного типа приза",
  invalid_audience_tariff: "Один из выбранных тарифов не найден в Minishop",
  invalid_spins: "Количество билетов: от 1 до 100",
  invalid_batch_id: "Некорректный идентификатор пакета",
  no_recipients: "Нет получателей: под условия никто не подошёл",
  too_many_refs: "В списке больше 5000 пользователей",
  too_many_recipients: "Получателей больше 20000, сузьте аудиторию или разбейте на части",
  promo_not_found: "Такого промокода нет в Минишопе. Сначала создайте его в разделе «Промокоды»",
  invalid_promo_code: "Некорректный промокод (до 64 символов, без пробелов)",
  promo_link_not_found: "Привязка уже удалена",
  invalid_convert_tariff: "Тариф для замены пробного периода не найден или не годится (нужен помесячный тариф)",
};

const SEGMENTS = [
  ["none", "Без подписки"],
  ["trial", "Пробная подписка (триал)"],
  ["paid", "Платная подписка"],
];
// Which categories a kind can be offered to: nothing to extend without a subscription, premium squad only on paid tariffs.
const ALLOWED = { days: ["trial", "paid"], traffic: ["trial", "paid"], premium: ["paid"] };
const allowedFor = (kind) => ALLOWED[kind] || ["none", "trial", "paid"];
const defaultAudience = (kind) => ({ segments: allowedFor(kind).slice(), tariff_keys: [] });

function csrf() {
  const m = document.cookie.match(/(?:^|;\s*)rw_webapp_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

async function api(path, method = "GET", body) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") headers["X-CSRF-Token"] = csrf();
  const res = await fetch(API + path, {
    method,
    credentials: "same-origin",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(ERRORS[data.error] || data.error || `HTTP ${res.status}`);
  return data;
}

const STYLE = `
.kwa{display:flex;flex-direction:column;gap:14px;color:var(--text);font-size:14px}
.kwa>[data-body]{display:flex;flex-direction:column;gap:14px}
.kwa-card{border:1px solid var(--border);border-radius:var(--radius-card,var(--radius,12px));padding:14px;
  background:var(--panel,var(--bg,transparent))}
.kwa-card h3{margin:0 0 12px;font-size:15px;display:flex;justify-content:space-between;align-items:center;gap:8px}
.kwa-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px 16px}
.kwa label{display:flex;flex-direction:column;gap:4px;color:var(--muted);font-size:12px}
.kwa label.kwa-check{flex-direction:row;align-items:center;gap:8px;color:var(--text);font-size:14px}
.kwa input,.kwa select,.kwa textarea{font:inherit;color:var(--text);background-color:var(--panel-2,var(--panel,#1f2430));
  border:1px solid var(--border);border-radius:var(--radius-control,8px);padding:7px 9px;color-scheme:inherit}
.kwa select option,.kwa select optgroup{background-color:var(--panel-2,var(--panel,#1f2430));color:var(--text)}
.kwa input[type=checkbox]{accent-color:var(--accent);box-sizing:border-box;width:18px;height:18px;min-width:18px;min-height:18px;
  flex:none;margin:0;padding:0}

.kwa textarea{min-height:54px;resize:vertical}
.kwa-btn:not(.admin-btn){border:1px solid var(--border);background:transparent;color:var(--text);border-radius:8px;padding:7px 12px;cursor:pointer;font:inherit}
.kwa-primary:not(.admin-btn){background:var(--accent);border-color:var(--accent);color:var(--accent-contrast,#fff)}
.kwa-danger{color:#e5484d}
.kwa-lvl{display:inline-block;min-width:44px;text-align:center;border-radius:6px;padding:1px 6px;font-size:11px;font-weight:600;
  background:rgba(127,127,127,.18);color:var(--muted)}
.kwa-lvl.warn{background:rgba(245,166,35,.2);color:#f5a623}
.kwa-lvl.error{background:rgba(229,72,77,.2);color:#e5484d}
.kwa-log td{font-size:12px;vertical-align:top}
.kwa-log code{font-size:11px;word-break:break-all;white-space:pre-wrap}
.kwa-table{width:100%;border-collapse:collapse}
.kwa-table td,.kwa-table th{padding:6px;border-bottom:1px solid var(--border);text-align:left;vertical-align:middle}
.kwa-table th{color:var(--muted);font-weight:500;font-size:12px}
.kwa-thumb{width:40px;height:40px;border-radius:10px;background:rgba(127,127,127,.12) center/cover no-repeat;display:flex;
  align-items:center;justify-content:center;font-size:20px}
.kwa-muted{color:var(--muted)}.kwa-off{opacity:.5}
.kwa-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.kwa-stats{display:flex;gap:18px;flex-wrap:wrap}.kwa-stats b{display:block;font-size:20px}
.kwa-img{display:flex;align-items:center;gap:12px}.kwa-img .kwa-thumb{width:72px;height:72px}
.kwa-msg{padding:8px 10px;border-radius:8px;background:rgba(127,127,127,.1)}
.kwa-scroll{overflow-x:auto}
.kwa{--text:var(--admin-text);--muted:var(--admin-muted);--border:var(--admin-border);--panel:var(--admin-card-bg);--panel-2:var(--admin-surface);font-size:13px;line-height:1.45;min-width:0}
.kwa [hidden]{display:none!important}
.kwa [data-body],.kwa .kwa-sections,.kwa .kwa-config{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0}
.kwa .admin-tabs{flex-wrap:wrap}
.kwa .admin-card-head,.kwa .admin-card-head h3{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:0}
.kwa .admin-card-head h3{font-size:14px;flex:1}
.kwa .admin-setting{gap:12px;padding:12px 18px}
.kwa .admin-setting-meta strong,.kwa .kwa-heading strong{color:var(--admin-text);font-size:13px;font-weight:550}
.kwa .admin-setting-control>.input{width:100%;min-width:0;box-sizing:border-box;font-size:13px}

.kwa .kwa-switch{position:relative;width:fit-content}
.kwa .kwa-switch input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;z-index:1}
.kwa .kwa-switch input:focus-visible+span{outline:2px solid var(--admin-ring)}
.kwa .kwa-heading{display:grid;gap:3px;padding:16px 18px;background:var(--admin-bg);border-bottom:1px solid var(--admin-border)}
.kwa .kwa-heading small,.kwa [data-size],.kwa [data-upload-note],.kwa .kwa-save span{font-size:12px;color:var(--admin-muted)}
.kwa .kwa-save{align-items:center;justify-content:space-between}
.kwa .kwa-banner-box{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:16px;align-items:start;container-type:normal}
.kwa .kwa-banner-box aside{position:sticky;top:12px;min-width:0}
.kwa .kwa-stage{padding:18px 0;display:grid;justify-items:center;grid-template-columns:minmax(0,1fr);overflow:hidden;background:var(--admin-bg);border-radius:10px}
.kwa [data-native-preview]{display:flex;align-items:center;gap:11px;padding:14px;border:1px solid var(--border,var(--admin-border));background:var(--panel,var(--admin-card-bg));border-radius:var(--radius,12px);color:var(--text,var(--admin-text))}
.kwa [data-native-preview] svg{flex:none;color:var(--accent,var(--admin-accent))}
.kwa [data-native-preview] span{display:grid;flex:1;min-width:0;overflow-wrap:anywhere;gap:3px;font-size:13px;line-height:1.18}
.kwa [data-native-preview] small,.kwa [data-native-preview] svg:last-child{color:var(--muted,var(--admin-muted));font-size:11px;line-height:1.28}
.kwa [data-screen]{max-width:100%;min-width:0}
.kwa [data-banner-prev]{box-sizing:border-box;display:grid;justify-items:center;overflow:hidden;position:relative;pointer-events:none}
.kwa [data-banner-prev] img{display:block}
.kwa [data-banner-prev] .kw-banner-row{display:flex;align-items:center;justify-content:space-between;width:100%;font-size:14px}
.kwa [data-banner-prev] span{min-width:0;line-height:1.3}
.kwa [data-banner-prev] button{border:none;border-radius:12px;font:inherit;font-weight:800;flex:none}
.kwa .kwa-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:12px}
.kwa .kwa-stats span{font-size:12px}
.kwa .kwa-form{grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr))}
.kwa input,.kwa select,.kwa textarea{min-width:0;max-width:100%;box-sizing:border-box}
.kwa .kwa-actions{margin-top:0}
.kwa .kwa-config{container-type:inline-size}
@container(max-width:850px){.kwa .kwa-banner-box{grid-template-columns:minmax(0,1fr)}.kwa .kwa-banner-box aside{position:static;grid-row:1}}
@container(max-width:460px){.kwa .admin-setting:not(:has(.kwa-switch)){grid-template-columns:minmax(0,1fr);gap:6px}.kwa .admin-setting:has(.kwa-switch){grid-template-columns:1fr auto}}

.kwa .kwa-colors{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px 12px;padding:16px 18px;border-bottom:1px solid var(--admin-border)}
@container(max-width:780px){.kwa .kwa-colors{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container(max-width:310px){.kwa .kwa-colors{grid-template-columns:1fr}}
.kwa [data-banner-fields] .kwa-colors{grid-template-columns:repeat(auto-fill,minmax(min(138px,100%),1fr))}
.kwa .kwa-colors:empty,.kwa .kwa-colors:not(:has(>.admin-setting:not([hidden]))){display:none}
.kwa .kwa-colors>.admin-setting{display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:7px;min-width:0;padding:0;border:0}
.kwa .kwa-colors .admin-setting-meta strong{font-size:12px;font-weight:500;line-height:1.4}
.kwa .kwa-colors .admin-setting-control{width:auto;flex:none}
.kwa .kwa-chip{display:inline-flex;align-items:center;gap:9px;position:relative;box-sizing:border-box;align-self:flex-start;width:122px;max-width:100%;height:38px;padding:6px 9px;border:1px solid var(--admin-border);background:var(--admin-surface-2);border-radius:9px;color:var(--admin-text);font:500 13px/1 var(--font-mono,monospace);cursor:pointer}
.kwa .kwa-chip::before{content:"";width:23px;height:23px;flex:none;border-radius:6px;background:var(--chip-color);box-shadow:inset 0 0 0 1px rgba(128,128,128,.34)}
.kwa .kwa-chip:hover{border-color:var(--admin-muted)}
.kwa .kwa-chip:focus-within{outline:2px solid var(--admin-ring);outline-offset:2px}
.kwa .kwa-chip>input[type=color]{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:0;border:0;opacity:0;cursor:pointer}
`;

const BULK_AUDIENCES = [
  ["all", "Все пользователи (кроме заблокированных)"],
  ["paid", "С платной подпиской"],
  ["trial", "На пробном периоде"],
  ["none", "Без активной подписки"],
  ["list", "Список пользователей (ниже)"],
];

const ICON = { nothing: "🍀", days: "📅", traffic: "📶", premium: "⚡", balance: "💰", discount: "🏷️", gift_code: "🎁", manual: "🏆" };

// Module-level state survives the host re-creating this view: unsaved form input is restored.
const cache = { data: null, at: 0, config: null, editor: null, tariffs: [], convertDefault: "start" };

const periodTariffs = () => (cache.tariffs || []).filter((t) => t.billing_model === "period");
const tariffLabel = (t) => `${t.title} (${t.key})${t.monthly_gb ? ` · ${t.monthly_gb} ГБ` : ""}${t.premium ? " · Premium" : ""}${t.enabled ? "" : " · выключен"}`;

function convertOptions(selected, emptyLabel) {
  return `<option value="" ${selected ? "" : "selected"}>${esc(emptyLabel)}</option>` + periodTariffs().map((t) => `<option value="${esc(t.key)}" ${t.key === selected ? "selected" : ""}>${esc(tariffLabel(t))}</option>`).join("");
}

function audienceText(a) {
  if (!a) return "";
  const parts = a.segments.map((sg) => {
    if (sg !== "paid" || !a.tariff_keys.length) return (SEGMENTS.find((x) => x[0] === sg) || [0, sg])[1];
    const names = a.tariff_keys.map((k) => (cache.tariffs.find((t) => t.key === k) || { title: k }).title);
    return `Платная: ${names.join(", ")}`;
  });
  return parts.join(" · ");
}

function audienceFields(kind, audience) {
  const a = audience || defaultAudience(kind);
  const allowed = allowedFor(kind);
  const tariffs = (cache.tariffs || []).filter((t) => kind !== "premium" || t.premium);
  const boxes = SEGMENTS.map(([key, label]) => {
    const off = !allowed.includes(key);
    return `<label class="kwa-check"><input type="checkbox" name="a_${key}" ${a.segments.includes(key) && !off ? "checked" : ""} ${off ? "disabled" : ""}> ${label}</label>`;
  }).join("");
  const list = tariffs.length
    ? `<div data-audience-tariffs style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:6px 12px;margin-top:8px">${tariffs
        .map((t) => `<label class="kwa-check"><input type="checkbox" name="at_${esc(t.key)}" ${a.tariff_keys.includes(t.key) ? "checked" : ""}> ${esc(tariffLabel(t))}</label>`)
        .join("")}</div>`
    : `<div class="kwa-muted">Список тарифов Minishop недоступен: приз будет доступен на любом платном тарифе.</div>`;
  const note =
    kind === "days" || kind === "traffic"
      ? "Без подписки этот приз выдать нельзя: продлевать или пополнять нечего."
      : kind === "premium"
        ? "Premium-трафик зачисляется сразу и только на платный тариф, в котором есть Premium-сквад."
        : "";
  return `<div style="grid-column:1/-1;border:1px solid var(--border);border-radius:10px;padding:10px 12px">
    <div style="font-weight:600;margin-bottom:6px">Кому доступен приз</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px 18px">${boxes}</div>
    <div data-audience-paid style="margin-top:8px"><div class="kwa-muted" style="margin-bottom:2px">Тарифы платной подписки (ничего не отмечено = любой платный тариф)</div>${list}</div>
    ${note ? `<div class="kwa-muted" style="margin-top:8px">${note}</div>` : ""}</div>`;
}

function formValues(form) {
  const values = {};
  for (const el of form.elements) {
    if (!el.name || el.type === "file") continue;
    values[el.name] = el.type === "checkbox" ? el.checked : el.value;
  }
  return values;
}

function applyValues(form, values) {
  if (!values) return;
  for (const el of form.elements) {
    if (!el.name || el.type === "file" || !(el.name in values)) continue;
    if (el.type === "checkbox") el.checked = Boolean(values[el.name]);
    else el.value = values[el.name];
  }
}

function thumb(p) {
  return p.image
    ? `<div class="kwa-thumb" style="background-image:url('${esc(p.image)}')"></div>`
    : `<div class="kwa-thumb">${ICON[p.kind] || "🎁"}</div>`;
}

function paramFields(kind, params = {}) {
  const f = (name, label, value, attrs = "") =>
    `<label>${label}<input name="p_${name}" value="${esc(value ?? "")}" ${attrs}></label>`;
  const validity = f("valid_days", "Код действует, дней", params.valid_days ?? 30, 'type="number" min="1" max="365"');
  const badge = f("badge", "Текст ярлыка на барабане (необязательно)", params.badge ?? "", 'maxlength="16" placeholder="например −20% или +3 дня"');
  const tile = `<label class="kwa-check"><input type="checkbox" name="p_tile_on" ${params.tile_bg ? "checked" : ""}> Своя подложка под картинку</label>
    <label>Цвет подложки (для тёмных PNG)<input type="color" name="p_tile_bg" value="${esc(params.tile_bg || "#ffffff")}"></label>`;
  return kindFields(kind, params, f, validity) + badge + tile;
}

function kindFields(kind, params, f, validity) {
  switch (kind) {
    case "days": {
      const def = periodTariffs().find((t) => t.key === cache.convertDefault);
      return (
        f("days", "Дней подписки", params.days ?? 1, 'type="number" min="1" max="365"') +
        `<label>Тариф вместо пробного периода<select name="p_convert_tariff">${convertOptions(params.convert_tariff || "", `По умолчанию из настроек${def ? `: ${def.title}` : ""}`)}</select>
          <span class="kwa-muted">Если приз выпал игроку на пробном периоде, триал заменяется этим платным тарифом ровно на указанное число дней с момента получения (остаток триала не прибавляется). Платным игрокам дни просто продлевают их тариф.</span></label>`
      );
    }
    case "traffic":
      return f("gb", "ГБ трафика", params.gb ?? 5, 'type="number" min="0.1" step="0.1"');
    case "premium":
      return f("gb", "ГБ Premium-трафика", params.gb ?? 5, 'type="number" min="0.1" step="0.1"');
    case "balance":
      return f("rub", "Сумма, ₽", params.rub ?? 50, 'type="number" min="1" step="1"');
    case "discount":
      return (
        f("percent", "Скидка, %", params.percent ?? 10, 'type="number" min="1" max="99"') +
        `<label>На что скидка<select name="p_applies_to">
          <option value="subscription" ${params.applies_to !== "all" ? "selected" : ""}>Подписка</option>
          <option value="all" ${params.applies_to === "all" ? "selected" : ""}>Любая покупка</option></select></label>` +
        validity
      );
    case "gift_code":
      return f("days", "Дней в подарочном коде", params.days ?? 7, 'type="number" min="1" max="365"') + validity;
    case "manual":
      return `<label style="grid-column:1/-1">Текст для победителя<textarea name="p_note">${esc(params.note || "")}</textarea></label>`;
    default:
      return "";
  }
}

const BANNER_URL = "/api/plugins/kiro-wheel/img/";

const LOGO_SRC = "data:image/webp;base64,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";
// Shared by the storefront and the admin preview.
function bannerDefaults(theme) {
  const full = theme.banner && theme.banner_fill;
  return {
    visible:true, ratio:full?"3/1":"auto", fit:full?"cover":"contain", width:100, height:140,
    align:"center", x:50, y:50, padding:full?0:14, radius:22, border:1,
    top:"#2a1107", bottom:"#0e0805", outline:"#f5be46", glow:true,
    layout:"below", showText:true, showButton:true, caption:"", action:"", font:13,
    text:"#f5be46", button:theme.btn_bg||"#ffffff", buttonText:theme.btn_text||"#1b1b1f",
    format:"webp", resolution:1080, quality:90,
  };
}

function paintBanner(card, options, ready) {
  const o = options;
  const pic = card.querySelector("img");
  const row = card.querySelector(".kw-banner-row");
  const text = row.querySelector("span");
  const action = row.querySelector("button");
  const auto = o.ratio === "auto";
  const overlay = o.layout === "overlay";
  const hasRow = o.layout !== "image" && (o.showText || o.showButton);
  Object.assign(card.style,{
    width:o.width+"%", minWidth:"0", maxWidth:"100%", justifySelf:o.align === "left"?"start":o.align==="right"?"end":"center",
    marginLeft:o.align==="left"?"0":"auto", marginRight:o.align==="right"?"0":"auto",
    padding:o.padding+"px", borderRadius:o.radius+"px", border:o.border+"px solid "+o.outline+"73",
    background:"linear-gradient(165deg,"+o.top+","+o.bottom+")", gridTemplateColumns:"minmax(0,1fr)",
    boxShadow:o.glow?"0 0 20px "+o.outline+"33":"none",
    animation:"none", gap:hasRow&&!overlay?"8px":"0",
  });
  if(o.glow && ready && !matchMedia("(prefers-reduced-motion: reduce)").matches && card.animate) {
    card.getAnimations().filter(a=>a.id==="wheel-glow").forEach(a=>a.cancel());
    card.animate([{boxShadow:"0 0 12px "+o.outline+"26"},{boxShadow:"0 0 24px "+o.outline+"59"}],
      {id:"wheel-glow",duration:1700,iterations:Infinity,direction:"alternate",easing:"ease-in-out"});
  } else card.getAnimations?.().filter(a=>a.id==="wheel-glow").forEach(a=>a.cancel());
  Object.assign(pic.style,{
    width:"100%",maxWidth:"none",maxHeight:"none",minWidth:"0",height:o.ratio==="fixed"?o.height+"px":"auto",
    aspectRatio:auto||o.ratio==="fixed"?"auto":o.ratio,objectFit:o.fit,
    objectPosition:o.x+"% "+o.y+"%",filter:"none",gridArea:"1/1",alignSelf:"center",
  });
  Object.assign(row.style,{
    display:hasRow?"flex":"none", flexWrap:"wrap", gap:"6px",boxSizing:"border-box",
    gridArea:overlay?"1/1":"2/1",alignSelf:"end",position:"relative",minWidth:"0",
    padding:overlay?"24px 12px 10px":o.padding<8?"4px 10px 10px":"0",
    background:overlay?"linear-gradient(transparent,rgba(0,0,0,.82))":"transparent",
  });
  Object.assign(text.style,{display:o.showText?"block":"none",flex:"1 1 88px",overflowWrap:"anywhere",
    color:o.text,fontSize:o.font+"px",opacity:"1"});
  Object.assign(action.style,{display:o.showButton?"block":"none",maxWidth:"100%",whiteSpace:"normal",
    overflowWrap:"anywhere",padding:"9px min(12px, 5%)",background:o.button,color:o.buttonText});
}

const bannerFields = [
  ["Показ на главной", "Настройте карточку, не меняя доступ к самому колесу."],
  ["visible","Показывать баннер"],["layout","Компоновка",{below:"Подпись снизу",overlay:"Подпись поверх",image:"Только изображение",native:"Нативная карточка"}],
  ["width","Ширина карточки, %",30,100],["align","Выравнивание",{left:"Слева",center:"По центру",right:"Справа"}],
  ["ratio","Формат изображения",{auto:"Исходные пропорции","4/1":"4:1 · узкий","3/1":"3:1 · панорама","5/2":"5:2","2/1":"2:1","16/9":"16:9","4/3":"4:3","1/1":"1:1 · квадрат",fixed:"Задать высоту"}],
  ["height","Высота изображения, px",48,600],["fit","Масштабирование",{contain:"Вписать целиком",cover:"Заполнить с обрезкой",fill:"Растянуть"}],
  ["x","Позиция по горизонтали, %",0,100],["y","Позиция по вертикали, %",0,100],
  ["Оформление", "Цвета и отступы действуют только на баннер."],
  ["padding","Отступ внутри, px",0,40],["radius","Скругление, px",0,60],["border","Толщина рамки, px",0,8],
  ["top","Верх градиента"],["bottom","Низ градиента"],["outline","Рамка и свечение"],["glow","Подсветка при доступном вращении"],
  ["Подпись и кнопка","Пустые поля сохраняют автоматический текст. Уведомления о призах и наградах имеют приоритет."],
  ["showText","Показывать подпись"],["caption","Подпись при доступном вращении",100],["font","Размер подписи, px",11,24],["text","Цвет подписи"],
  ["showButton","Показывать кнопку"],["action","Текст кнопки вращения",32],["button","Фон кнопки"],["buttonText","Цвет текста кнопки"],
  ["Загрузка файла","Выберите параметры до загрузки. Лимит готового файла — 1 МБ. JPEG заменяет прозрачность цветом фона."],
  ["format","Формат файла",{webp:"WebP",png:"PNG",jpeg:"JPEG"}],["resolution","Максимальная ширина, px",320,2560],["quality","Качество, %",30,100],
];
function bannerEditor(c) {
  const values = {...bannerDefaults({...c,banner:c.banner_image_id}), ...c.banner_options};
  let fields="";
  for(const [key,label,a,b] of bannerFields){
    if(!(key in values)){
      fields+='<div class="kwa-heading"><strong>'+esc(key)+'</strong><small>'+esc(label)+'</small></div>';
      continue;
    }
    const value=values[key], name="bn_"+key;
    let field;
    if(typeof a==="object")field='<select name="'+name+'">'+Object.entries(a).map(([v,t])=>'<option value="'+v+'" '+(v===value?'selected':'')+'>'+esc(t)+'</option>').join("")+'</select>';
    else if(typeof value==="boolean")field='<input type="checkbox" name="'+name+'" '+(value?'checked':'')+'>';
    else if(b!==undefined)field='<input required type="number" min="'+a+'" max="'+b+'" name="'+name+'" value="'+value+'">';
    else field='<input name="'+name+'" '+(a?'type="text" placeholder="Автоматически" maxlength="'+a+'"':'type="color"')+' value="'+esc(value)+'">';
    fields+='<label>'+esc(label)+field+'</label>';
  }
  return `<div class="kwa-banner-box" data-page="Баннер">
    <section class="admin-card"><div class="admin-card-head"><h3>Баннер на главной</h3><button type="button" class="admin-btn kwa-btn" data-reset-banner>Сбросить стиль</button></div>
    <div data-banner-fields>${fields}</div>
    <div class="admin-card-body"><input type="hidden" name="banner_image_id" value="${esc(c.banner_image_id)}">
    <input hidden type="file" accept="image/png,image/jpeg,image/webp" data-banner-file>
    <button class="admin-btn" type="button" data-upload-here>Выбрать файл</button></div></section>
    <aside><div class="admin-card"><div class="admin-card-head"><h3>Предпросмотр</h3>
    <select aria-label="Ширина предпросмотра" data-preview-width><option value="360">360 px</option><option value="320">320 px</option><option value="430">430 px</option></select></div>
    <div class="admin-card-body"><div class="kwa-stage"><div data-screen><div data-native-preview hidden><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="13" r="9"/><circle cx="12" cy="13" r="2"/><path d="M12 15v7m-2-9H3m11 0h7M5.7 6.7l4.9 4.9m2.8 2.8 4.9 4.9m0-12.6-4.9 4.9m-2.8 2.8-4.9 4.9"/><path d="M10 2h4l-2 5z" fill="currentColor" stroke-linejoin="round"/></svg><span><strong></strong><small></small></span><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></div><div data-banner-prev><img alt=""><div class="kw-banner-row"><span></span><button type="button" tabindex="-1"></button></div></div></div></div>
    <small data-size></small>
    <div class="kwa-actions"><button type="button" class="admin-btn kwa-btn" data-upload>Загрузить баннер</button>
    <button type="button" class="admin-btn kwa-btn" data-banner-clear>Вернуть логотип</button></div>
    <div role="status" data-upload-note></div></div></div></aside></div>`;
}
function getOptions(form) {
  const options={};
  for(const field of form.elements)if(field.name?.startsWith("bn_")){
    options[field.name.slice(3)]=field.type==="checkbox"?field.checked:field.type==="number"?Number(field.value):field.value;
  }
  return options;
}
function compactColors(container) {
  for (const input of container.querySelectorAll('input[type="color"]')) {
    if (input.closest(".kwa-chip")) continue;
    const row = input.closest(".admin-setting");
    if (row) {
      let grid = row.previousElementSibling;
      if (!grid?.classList.contains("kwa-colors")) {
        grid = document.createElement("div");
        grid.className = "kwa-colors";
        row.before(grid);
      }
      grid.append(row);
    }
    const chip = document.createElement("span");
    chip.className = "kwa-chip";
    const code = document.createElement("span");
    code.setAttribute("aria-hidden", "true");
    input.before(chip);
    chip.append(input, code);
    const sync = () => {
      chip.style.setProperty("--chip-color", input.value);
      code.textContent = input.value.toUpperCase();
    };
    input.addEventListener("input", sync);
    input.addEventListener("change", sync);
    sync();
  }
}

function settingRow(label) {
  const input=label.querySelector("input,select");
  if(!input)return;
  const row=document.createElement("div");
  row.className="admin-setting";
  label.replaceWith(row);
  const control=document.createElement("div");
  control.className="admin-setting-control";
  const title=document.createElement("strong");
  title.textContent=label.firstChild.nodeType===3?label.firstChild.textContent.trim():label.lastChild.textContent.trim();
  const hint=label.querySelector(".kwa-muted");
  input.id="wheel-"+input.name;
  label.htmlFor=input.id;
  label.className="admin-setting-meta";
  label.replaceChildren(title);
  if(hint)label.append(hint);
  control.append(input);
  row.append(label,control);
  if(input.type==="checkbox"){
    const track=document.createElement("span");
    track.className="admin-switch-root";
    track.innerHTML='<span class="admin-switch-thumb"></span>';
    input.setAttribute("role","switch");
    control.classList.add("kwa-switch");
    control.append(track);
    const sync=()=>track.dataset.state=input.checked?"checked":"unchecked";
    input.addEventListener("change",sync);sync();
  } else if (input.type !== "color") input.classList.add("input");
}

function organize(root, form) {
  const body=root.querySelector("[data-body]");
  body.classList.remove("kwa-muted");
  const cards=[...body.children];
  const pages=["Настройки","Баннер","Призы","Билеты","История","Журнал"];
  const nav=document.createElement("nav");
  nav.className="admin-tabs";nav.setAttribute("aria-label","Разделы колеса");
  cards[0].after(nav);
  const shell=form.parentElement;
  shell.className="kwa-config";
  form.className="kwa-sections";
  shell.querySelector("h3").remove();
  let section;
  const group=(title)=>{
    section=document.createElement("section");section.className="admin-card";
    section.dataset.page="Настройки";
    section.innerHTML='<div class="admin-card-head"><h3>'+esc(title)+'</h3></div>';
    form.append(section);
  };
  const nodes=[...form.children];group("Общие настройки");
  for(const node of nodes){
    if(node.classList.contains("kwa-banner-box")){form.append(node);continue}
    if(node.tagName==="DIV"&&node.style.borderTop){group(node.textContent);node.remove();continue}
    if(node.querySelector('[name="daily_free_spins"]'))group("Вращения и призы");
    section.append(node);
    if(node.tagName==="LABEL")settingRow(node);
    else node.classList.add("admin-card-body");
  }
  form.querySelectorAll("[data-banner-fields] > label").forEach(settingRow);
  compactColors(form);
  cards.forEach((card,i)=>{
    if(i===1)return;
    card.dataset.page=["","","Призы","Билеты","Билеты","Билеты","История","Журнал"][i];
    card.className="admin-card";
    const title=card.firstElementChild;
    const head=document.createElement("div");head.className="admin-card-head";
    head.append(title);
    const content=document.createElement("div");content.className="admin-card-body";
    content.append(...card.childNodes);card.append(head,content);
  });
  const actions=shell.querySelector(":scope > .kwa-actions");
  actions.classList.add("kwa-save");
  const status=document.createElement("span");status.setAttribute("role","status");
  actions.prepend(status);
  for(const type of ["input","change"])form.addEventListener(type,e=>{
    if(!e.target.matches("[data-preview-width],[data-banner-file]"))status.textContent="Есть несохранённые изменения";
  });
  if(cache.config)status.textContent="Есть несохранённые изменения";
  if(cache.saved){status.textContent="Настройки сохранены";cache.saved=false}

  function select(page){
    cache.page=page;
    shell.hidden=!pages.slice(0,2).includes(page);
    body.querySelectorAll("[data-page]").forEach(el=>el.hidden=Boolean(el.dataset.page)&&el.dataset.page!==page);
    for(const b of nav.children){
      b.classList.toggle("active",b.textContent===page);
      b.setAttribute("aria-pressed",String(b.textContent===page));
    }
    window.requestAnimationFrame(()=>form.dispatchEvent(new Event("preview")));
  }
  for(const page of pages){
    const b=document.createElement("button");b.type="button";b.textContent=page;b.onclick=()=>select(page);nav.append(b);
  }
  select(cache.page||pages[0]);
  form.onsubmit=e=>e.preventDefault();
  form.addEventListener("invalid",e=>select(e.target.closest("[data-page]").dataset.page),true);
}

async function resizeBanner(file, options) {
  if (!["image/jpeg","image/png","image/webp"].includes(file.type)) throw new Error("Выберите PNG, JPEG или WebP");
  if (file.size > 20*1024*1024) throw new Error("Исходный файл больше 20 МБ");
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement("canvas");
  const scale=Math.min(1,options.resolution/bitmap.width,4096/bitmap.height);
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext("2d");
  if(options.format==="jpeg"){ctx.fillStyle=options.top;ctx.fillRect(0,0,canvas.width,canvas.height)}
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  const mime="image/"+options.format;
  const blob=await new Promise(r=>canvas.toBlob(r,mime,options.quality/100));
  if(!blob || blob.type!==mime)throw new Error("Браузер не поддерживает выбранный формат");
  if(blob.size>1024*1024)throw new Error("Файл больше 1 МБ. Уменьшите ширину или качество.");
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function resizeImage(file) {
  const bitmap = await createImageBitmap(file);
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const scale = Math.max(size / bitmap.width, size / bitmap.height);
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
  let blob = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.86));
  if (!blob || blob.type !== "image/webp") blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(binary);
}

function mountSettings(target) {
  const root = document.createElement("div");
  root.className = "kwa";
  root.innerHTML = `<style>${STYLE}</style><div data-body class="kwa-muted">Загрузка…</div>`;
  target.replaceChildren(root);
  const st = { root, data: null, editing: null, disposed: false };
  const body = () => root.querySelector("[data-body]");

  async function load() {
    try {
      st.data = await api("/overview");
      cache.tariffs = st.data.tariffs || [];
      cache.convertDefault = (st.data.config && st.data.config.trial_convert_tariff) || "";
      cache.data = st.data;
      cache.at = Date.now();
      if (!st.disposed) render();
    } catch (err) {
      body().innerHTML = `<div class="kwa-msg">Ошибка: ${esc(err.message)}</div>`;
    }
  }

  function render() {
    const d = st.data;
    const c = d.config;
    const s = d.stats || {};
    const totalChance = d.prizes.filter((p) => p.enabled).reduce((a, p) => a + (p.kind === "nothing" ? 0 : p.chance), 0);
    body().innerHTML = `
      <div class="kwa-card"><h3>Колесо удачи <span class="admin-badge">${c.enabled ? "Включено" : "Выключено"}</span></h3>
        <div class="kwa-stats">
          <div><b>${s.day ?? 0}</b><span class="kwa-muted">вращений за сутки</span></div>
          <div><b>${s.month ?? 0}</b><span class="kwa-muted">за 30 дней</span></div>
          <div><b>${s.players ?? 0}</b><span class="kwa-muted">игроков всего</span></div>
          <div><b>${Math.round(totalChance)}%</b><span class="kwa-muted">шанс выигрыша</span></div>
        </div></div>

      <div class="kwa-card"><h3>Настройки</h3><form data-config class="kwa-form">
        <label class="kwa-check"><input type="checkbox" name="enabled" ${c.enabled ? "checked" : ""}> Колесо включено</label>
        <label class="kwa-check"><input type="checkbox" name="require_active_subscription" ${c.require_active_subscription ? "checked" : ""}> Только с активной подпиской</label>
        <label class="kwa-check"><input type="checkbox" name="notify_admins_on_manual" ${c.notify_admins_on_manual ? "checked" : ""}> Уведомлять меня о ручных призах</label>
        <label>Заголовок<input name="title" value="${esc(c.title)}" maxlength="80"></label>
        <label>Подзаголовок<input name="subtitle" value="${esc(c.subtitle)}" maxlength="200"></label>
        <label>Бесплатных вращений в день<input name="daily_free_spins" type="number" min="0" max="20" value="${esc(c.daily_free_spins)}"><span class="kwa-muted">Не выдаются, пока включены ежедневные награды</span></label>
        <label>Вращений за каждую оплату<input name="spins_per_payment" type="number" min="0" max="50" value="${esc(c.spins_per_payment)}"></label>
        <label>Максимум накопленных бонусных<input name="max_bonus_spins" type="number" min="0" max="1000" value="${esc(c.max_bonus_spins)}"></label>
        <label>Смещение дня от UTC, ч (МСК = 3)<input name="day_offset_hours" type="number" min="-12" max="14" value="${esc(c.day_offset_hours)}"></label>
        <label class="kwa-check"><input type="checkbox" name="show_feed" ${c.show_feed ? "checked" : ""}> Показывать ленту победителей (ники скрыты: s***od)</label>
        <label class="kwa-check"><input type="checkbox" name="allow_gift" ${c.allow_gift ? "checked" : ""}> Можно подарить приз другу</label>
        <label class="kwa-check"><input type="checkbox" name="allow_reroll" ${c.allow_reroll ? "checked" : ""}> Можно отказаться и крутить ещё раз (1 раз)</label>
        <label>Подарок действует, дней<input name="gift_ttl_days" type="number" min="1" max="90" value="${esc(c.gift_ttl_days)}"></label>
        <label class="kwa-check"><input type="checkbox" name="debug_log" ${c.debug_log ? "checked" : ""}> Подробный журнал (для диагностики, записывает каждый запрос состояния)</label>
        <div style="grid-column:1/-1;margin-top:22px;padding-top:16px;border-top:1px solid var(--border);font-weight:600">Пробный период и призы-дни</div>
        <label>Тариф по умолчанию вместо пробного периода<select name="trial_convert_tariff">${convertOptions(c.trial_convert_tariff || "", "Тариф по умолчанию в Minishop")}</select></label>
        <div style="grid-column:1/-1" class="kwa-muted">Если игроку на пробном периоде выпал приз «дни подписки», триал заменяется этим платным тарифом на выигранное число дней (как при ручной смене тарифа в админке: его сквады, лимиты и устройства; пробный период после этого считается использованным). В самом призе можно выбрать другой тариф. Список тарифов берётся из Minishop.${cache.tariffs.length ? "" : " <b>Сейчас список тарифов получить не удалось.</b>"}</div>
        <div style="grid-column:1/-1;margin-top:22px;padding-top:16px;border-top:1px solid var(--border);font-weight:600">Ежедневные награды за вход</div>
        <label class="kwa-check" style="grid-column:1/-1"><input type="checkbox" name="daily_enabled" ${c.daily_enabled ? "checked" : ""}> Включить календарь ежедневных наград (заменяет бесплатное вращение раз в сутки)</label>
        <div style="grid-column:1/-1" class="kwa-muted">Игрок получает билетики (бонусные вращения), если заходит каждый день: серия из 7 дней, пропуск дня сбрасывает её на день 1, после 7-го дня круг начинается заново. Сутки считаются по смещению пояса выше. Вращения за оплату работают как раньше.</div>
        <div style="grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(90px,1fr));gap:8px">${(c.daily_rewards || [1, 1, 2, 2, 3, 3, 5])
          .map((v, i) => `<label>День ${i + 1}<input name="daily_reward_${i}" type="number" min="0" max="100" value="${esc(v)}"></label>`)
          .join("")}</div>
        <div style="grid-column:1/-1;margin-top:22px;padding-top:16px;border-top:1px solid var(--border);font-weight:600">Оформление</div>
        <label>Верх фона колеса<input name="bg_from" type="color" value="${esc(c.bg_from)}"></label>
        <label>Низ фона колеса<input name="bg_to" type="color" value="${esc(c.bg_to)}"></label>
        <label>Текст на колесе<input name="text_color" type="color" value="${esc(c.text_color)}"></label>
        <label>Фон кнопки<input name="btn_bg" type="color" value="${esc(c.btn_bg)}"></label>
        <label>Текст кнопки<input name="btn_text" type="color" value="${esc(c.btn_text)}"></label>
        <label>Верх окна выигрыша<input name="win_from" type="color" value="${esc(c.win_from)}"></label>
        <label>Низ окна выигрыша<input name="win_to" type="color" value="${esc(c.win_to)}"></label>
        <label>Текст выигрыша<input name="win_text" type="color" value="${esc(c.win_text)}"></label>
        <label class="kwa-check"><input type="checkbox" name="tile_enabled" ${c.tile_enabled ? "checked" : ""}> Подложка под картинки призов</label>
        <label>Цвет подложки<input name="tile_bg" type="color" value="${esc(c.tile_bg)}"></label>
        ${bannerEditor(c)}
      </form><div class="kwa-actions"><button type="button" class="admin-btn admin-btn-primary kwa-btn kwa-primary" data-save-config>Сохранить настройки</button></div></div>

      <div class="kwa-card"><h3>Призы <span style="display:inline-flex;gap:8px;flex-wrap:wrap"><button type="button" class="admin-btn kwa-btn" data-starter title="Добавить готовый набор: 15 призов с картинками. Уже существующие по названию пропускаются.">Стартовый набор (15)</button><button type="button" class="admin-btn admin-btn-primary kwa-btn kwa-primary" data-add>+ Добавить приз</button></span></h3>
        <div data-editor></div>
        ${d.prizes.length ? `<div class="kwa-scroll"><table class="kwa-table">
          <tr><th></th><th>Приз</th><th>Кому</th><th>Вес</th><th>Шанс</th><th>Остаток</th><th>Выпал за 30д</th><th></th></tr>
          ${d.prizes
            .map(
              (p) => `<tr class="${p.enabled ? "" : "kwa-off"}"><td>${thumb(p)}</td>
                <td><b>${esc(p.title)}</b><br><span class="kwa-muted">${esc(p.label)}</span></td>
                <td class="kwa-muted" style="font-size:12px">${esc(audienceText(p.audience))}${p.kind === "days" && p.params && p.params.convert_tariff ? `<br>триал → ${esc((cache.tariffs.find((t) => t.key === p.params.convert_tariff) || { title: p.params.convert_tariff }).title)}` : ""}</td>
                <td>${esc(p.weight)}</td><td>${p.enabled ? `${esc(p.chance)}%` : "выкл"}</td>
                <td>${p.stock == null ? "∞" : esc(p.stock)}</td><td>${esc(p.won_30d)}</td>
                <td style="white-space:nowrap"><button type="button" class="admin-btn kwa-btn" data-edit="${p.id}">Изменить</button>
                <button type="button" class="admin-btn kwa-btn kwa-danger" data-del="${p.id}">✕</button></td></tr>`
            )
            .join("")}</table></div>` : `<p class="kwa-muted">Призов пока нет. Добавьте несколько и включите колесо.</p>`}
        <p class="kwa-muted" style="margin:10px 0 0">Шанс = вес приза / сумма весов включённых призов, считается среди призов,
          доступных конкретному игроку: у каждого приза задана аудитория (без подписки, пробная, платная и при желании
          конкретные тарифы). «Дни» и «трафик» нельзя выдать без подписки, Premium-трафик выдаётся только платным
          тарифам с Premium. Колонка «Кому» показывает текущую аудиторию.</p></div>

      <div class="kwa-card"><h3>Выдать бонусные вращения</h3><div class="kwa-form">
        <label>Пользователь (ID, Telegram ID, @username или ms_…)<input data-grant-user></label>
        <label>Сколько вращений<input data-grant-count type="number" min="1" max="100" value="1"></label>
      </div><div class="kwa-actions"><button type="button" class="admin-btn admin-btn-primary kwa-btn kwa-primary" data-grant>Выдать</button></div></div>

      <div class="kwa-card"><h3>Массовое начисление билетов</h3>
        <p class="kwa-muted" style="margin:0 0 10px">Бонусные вращения для целой аудитории или списка пользователей. Заблокированные пропускаются.
          Сначала нажмите «Проверить»: счётчик покажет, сколько человек подходит, ничего не записывая. Повторная отправка
          того же запроса после сбоя связи не начислит билеты дважды.</p>
        <div data-bulk-form class="kwa-form">
          <label>Кому<select data-bulk-audience>${BULK_AUDIENCES.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}</select></label>
          <label>Билетов каждому<input data-bulk-spins type="number" min="1" max="100" value="1"></label>
          <label data-bulk-refs-wrap hidden style="grid-column:1/-1">Список: ID, Telegram ID, @username или ms_… (по одному в строке или через запятую, до 5000)
            <textarea data-bulk-refs rows="4"></textarea></label>
          <label style="grid-column:1/-1">Комментарий (виден получателям в уведомлении, до 200 символов)<input data-bulk-comment maxlength="200"></label>
          <label class="kwa-check"><input type="checkbox" data-bulk-notify checked> Уведомить в Telegram</label>
          <label class="kwa-check"><input type="checkbox" data-bulk-ignorecap> Игнорировать лимит накопления</label>
        </div>
        <div class="kwa-actions">
          <button type="button" class="admin-btn kwa-btn" data-bulk-check>Проверить</button>
          <button type="button" class="admin-btn admin-btn-primary kwa-btn kwa-primary" data-bulk-run>Начислить</button>
        </div>
        <div data-bulk-out class="kwa-muted" style="margin-top:10px"></div>
        <h3 style="margin:16px 0 8px;font-size:13px">История начислений</h3>
        <div data-bulk-history class="kwa-scroll"><p class="kwa-muted">Загрузка…</p></div></div>

      <div class="kwa-card"><h3>Билеты за промокод</h3>
        <p class="kwa-muted" style="margin:0 0 10px">Создайте код в Минишопе (раздел «Промокоды», любой бонус, например +1 день), затем привяжите его здесь.
          Билеты начисляются в течение минуты после активации, только за активации после привязки.</p>
        <div data-promo-body class="kwa-scroll"><p class="kwa-muted">Загрузка…</p></div>
        <div data-promo-form class="kwa-form" style="margin-top:12px;align-items:end">
          <label>Промокод из Минишопа<input data-promo-code maxlength="64" placeholder="SPRING"></label>
          <label>Билетов за активацию<input data-promo-spins type="number" min="1" max="100" value="1"></label>
          <label>Заметка<input data-promo-note maxlength="200"></label>
          <label class="kwa-check"><input type="checkbox" data-promo-ignorecap checked> Игнорировать лимит накопления</label>
          <label class="kwa-check"><input type="checkbox" data-promo-active checked> Активна</label>
        </div>
        <div class="kwa-actions"><button type="button" class="admin-btn admin-btn-primary kwa-btn kwa-primary" data-promo-save>Привязать / сохранить</button></div></div>

      <div class="kwa-card"><h3>Последние вращения</h3>${d.recent.length ? `<div class="kwa-scroll"><table class="kwa-table">
        <tr><th>Когда</th><th>Пользователь</th><th>Приз</th><th>Статус</th></tr>
        ${d.recent
          .map(
            (r) => `<tr><td>${new Date(r.at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
              <td>${esc(r.user || "")} <span class="kwa-muted">${esc(r.user_id)}</span></td>
              <td>${esc(r.prize)}${r.code ? `<br><code>${esc(r.code)}</code>` : ""}${r.note ? `<br><span class="kwa-muted">${esc(r.note)}</span>` : ""}</td>
              <td class="kwa-muted">${esc(r.status || "")}<br>${r.source === "daily" ? "ежедневное" : r.source === "reroll" ? "перекрутка" : "бонусное"}</td></tr>`
          )
          .join("")}</table></div>` : `<p class="kwa-muted">Вращений ещё не было</p>`}</div>

      <div class="kwa-card"><h3>Журнал плагина <span class="kwa-muted" data-log-counts></span></h3>
        <p class="kwa-muted" style="margin:0 0 10px">Ошибки, отказы и ключевые события колеса. Если у игроков что-то не работает,
          скачайте журнал и отправьте разработчику: ID пользователей и коды подарков в файле скрыты.</p>
        <div class="kwa-form" style="align-items:end">
          <label>Показывать<select data-log-level>
            <option value="">Все события</option><option value="warn">Предупреждения и ошибки</option><option value="error">Только ошибки</option></select></label>
          <label class="kwa-check"><input type="checkbox" data-log-mask checked> Скрыть ID пользователей и коды подарков</label>
        </div>
        <div class="kwa-actions" style="margin:10px 0">
          <button type="button" class="admin-btn admin-btn-primary kwa-btn kwa-primary" data-log-download>Скачать журнал</button>
          <button type="button" class="admin-btn kwa-btn" data-log-copy>Скопировать</button>
          <button type="button" class="admin-btn kwa-btn" data-log-refresh>Обновить</button>
          <button type="button" class="admin-btn kwa-btn kwa-danger" data-log-clear>Очистить</button>
        </div>
        <div data-log-msg class="kwa-muted"></div>
        <div data-log-body class="kwa-scroll"><p class="kwa-muted">Загрузка…</p></div>
        <textarea data-log-text readonly hidden style="width:100%;min-height:160px;margin-top:8px"></textarea></div>`;

    root.querySelector("[data-save-config]").addEventListener("click", saveConfig);
    root.querySelector("[data-add]").addEventListener("click", () => openEditor(null));
    root.querySelector("[data-starter]").addEventListener("click", addStarter);
    root.querySelector("[data-grant]").addEventListener("click", grantSpins);
    bindLog();
    bindBulk();
    bindPromo();
    root.querySelectorAll("[data-edit]").forEach((b) =>
      b.addEventListener("click", () => openEditor(d.prizes.find((p) => String(p.id) === b.dataset.edit)))
    );
    root.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => removePrize(b.dataset.del)));
    const configForm = root.querySelector("[data-config]");
    applyValues(configForm, cache.config);
    organize(root,configForm);
    bindBanner();
    const keepConfig = (e) => {
      if(!e.target.matches("[data-preview-width],[data-banner-file]")) cache.config = formValues(configForm);
    };
    configForm.addEventListener("input", keepConfig);
    configForm.addEventListener("change", keepConfig);
    if (cache.editor) {
      const draftPrize = cache.editor.prizeId == null ? null : d.prizes.find((p) => p.id === cache.editor.prizeId) || null;
      openEditor(draftPrize, true);
    }
  }

  async function saveConfig(e) {
    const form = root.querySelector("[data-config]");
    const fd = new FormData(form);
    const body = {
      enabled: form.enabled.checked,
      require_active_subscription: form.require_active_subscription.checked,
      notify_admins_on_manual: form.notify_admins_on_manual.checked,
      show_feed: form.show_feed.checked,
      allow_gift: form.allow_gift.checked,
      allow_reroll: form.allow_reroll.checked,
      tile_enabled: form.tile_enabled.checked,
      debug_log: form.debug_log.checked,
    };
    for (const key of [
      "title", "subtitle", "daily_free_spins", "spins_per_payment", "max_bonus_spins", "day_offset_hours", "gift_ttl_days",
      "bg_from", "bg_to", "text_color", "btn_bg", "btn_text", "win_from", "win_to", "win_text", "tile_bg", "banner_image_id",
      "trial_convert_tariff",
    ])
      body[key] = fd.get(key);
    if (!form.reportValidity()) return;
    if (cache.bannerChanged) body.banner_options=getOptions(form);
    body.daily_enabled = form.daily_enabled.checked;
    body.daily_rewards = [0, 1, 2, 3, 4, 5, 6].map((i) => Number(fd.get(`daily_reward_${i}`)));
    e.target.disabled = true;
    try {
      await api("/config", "PUT", body);
      cache.config = null;
      cache.bannerChanged=false;
      cache.saved=true;
      await load();
    } catch (err) {
      alert(err.message);
      e.target.disabled = false;
    }
  }

  function openEditor(prize, restore = false) {
    if (!restore) cache.editor = null;
    const p = prize || { kind: "days", title: "", description: "", params: {}, weight: 10, stock: null, color: "", image_id: null, image: null, enabled: true, position: 0 };
    st.editing = { ...p };
    const box = root.querySelector("[data-editor]");
    box.innerHTML = `<div class="kwa-card" style="margin-bottom:12px"><h3>${prize ? "Изменить приз" : "Новый приз"}</h3>
      <form class="kwa-form" data-prize>
        <label>Название<input name="title" maxlength="80" value="${esc(p.title)}" required></label>
        <label>Тип приза<select name="kind">${Object.entries(KINDS)
          .map(([k, v]) => `<option value="${k}" ${k === p.kind ? "selected" : ""}>${v}</option>`)
          .join("")}</select></label>
        <div data-params style="display:contents">${paramFields(p.kind, p.params)}</div>
        <div data-audience style="display:contents">${audienceFields(p.kind, prize ? p.audience : null)}</div>
        <label>Вес (чем больше, тем чаще)<input name="weight" type="number" min="0" value="${esc(p.weight)}"></label>
        <label>Остаток (пусто = без лимита)<input name="stock" type="number" min="0" value="${p.stock == null ? "" : esc(p.stock)}"></label>
        <label>Цвет ярлыка на барабане<input name="color" type="color" value="${esc(p.color || "#7c5cff")}"></label>
        <label>Порядок показа<input name="position" type="number" value="${esc(p.position || 0)}"></label>
        <label style="grid-column:1/-1">Описание<textarea name="description" maxlength="300">${esc(p.description)}</textarea></label>
        <div class="kwa-img" style="grid-column:1/-1"><div class="kwa-thumb" data-preview style="${p.image ? `background-image:url('${esc(p.image)}')` : ""}">${p.image ? "" : ICON[p.kind] || "🎁"}</div>
          <label>Картинка приза (PNG/JPEG/WEBP, будет уменьшена до 256×256)<input type="file" accept="image/*" data-file></label>
          ${p.image_id ? `<button type="button" class="admin-btn kwa-btn" data-clear-img>Убрать картинку</button>` : ""}</div>
        <label class="kwa-check"><input type="checkbox" name="enabled" ${p.enabled ? "checked" : ""}> Приз включён</label>
      </form>
      <div class="kwa-actions"><button type="button" class="admin-btn admin-btn-primary kwa-btn kwa-primary" data-save-prize>Сохранить приз</button>
        <button type="button" class="admin-btn kwa-btn" data-cancel>Отмена</button><span class="kwa-muted" data-status></span></div></div>`;
    const form = box.querySelector("[data-prize]");
    const preview = box.querySelector("[data-preview]");
    const keepDraft = () =>
      (cache.editor = {
        prizeId: prize ? prize.id : null,
        fields: formValues(form),
        image_id: st.editing.image_id,
        image: preview.style.backgroundImage,
      });
    if (restore && cache.editor) {
      const draft = cache.editor;
      if (draft.fields.kind) {
        form.kind.value = draft.fields.kind;
        box.querySelector("[data-params]").innerHTML = paramFields(form.kind.value, {});
        box.querySelector("[data-audience]").innerHTML = audienceFields(form.kind.value, null);
      }
      applyValues(form, draft.fields);
      st.editing.image_id = draft.image_id;
      if (draft.image) {
        preview.textContent = "";
        preview.style.backgroundImage = draft.image;
      }
    }
    compactColors(form);
    const syncAudience = () => {
      const paid = form.elements.a_paid;
      const tariffsBox = box.querySelector("[data-audience-paid]");
      if (paid && tariffsBox) tariffsBox.hidden = !paid.checked;
    };
    form.addEventListener("input", keepDraft);
    form.addEventListener("change", () => {
      syncAudience();
      keepDraft();
    });
    form.kind.addEventListener("change", () => {
      box.querySelector("[data-params]").innerHTML = paramFields(form.kind.value, {});
      compactColors(form);
      box.querySelector("[data-audience]").innerHTML = audienceFields(form.kind.value, null);
      syncAudience();
      keepDraft();
    });
    syncAudience();
    box.querySelector("[data-cancel]").addEventListener("click", () => {
      cache.editor = null;
      box.innerHTML = "";
    });
    const clear = box.querySelector("[data-clear-img]");
    if (clear)
      clear.addEventListener("click", () => {
        st.editing.image_id = null;
        const pv = box.querySelector("[data-preview]");
        pv.style.backgroundImage = "";
        pv.textContent = ICON[form.kind.value] || "🎁";
        keepDraft();
      });
    box.querySelector("[data-file]").addEventListener("change", async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const status = box.querySelector("[data-status]");
      status.textContent = "Загрузка картинки…";
      try {
        const data = await resizeImage(file);
        const res = await api("/images", "POST", { data });
        st.editing.image_id = res.image_id;
        const pv = box.querySelector("[data-preview]");
        pv.textContent = "";
        pv.style.backgroundImage = `url('${res.url}')`;
        status.textContent = "Картинка загружена";
        keepDraft();
      } catch (err) {
        status.textContent = `Ошибка: ${err.message}`;
      }
    });
    box.querySelector("[data-save-prize]").addEventListener("click", async (e) => {
      const fd = new FormData(form);
      const params = {};
      for (const [k, v] of fd.entries()) if (k.startsWith("p_")) params[k.slice(2)] = v;
      if (!params.tile_on) delete params.tile_bg;
      delete params.tile_on;
      if (params.convert_tariff === "") delete params.convert_tariff;
      const audience = {
        segments: SEGMENTS.map(([k]) => k).filter((k) => form.elements[`a_${k}`] && form.elements[`a_${k}`].checked && !form.elements[`a_${k}`].disabled),
        tariff_keys: (cache.tariffs || []).map((t) => t.key).filter((k) => form.elements[`at_${k}`] && form.elements[`at_${k}`].checked),
      };
      if (!audience.segments.length) {
        box.querySelector("[data-status]").textContent = `Ошибка: ${ERRORS.audience_empty}`;
        return;
      }
      const payload = {
        audience,
        title: fd.get("title"),
        kind: fd.get("kind"),
        description: fd.get("description"),
        params,
        weight: fd.get("weight"),
        stock: fd.get("stock") === "" ? null : fd.get("stock"),
        color: fd.get("color"),
        position: fd.get("position"),
        enabled: form.enabled.checked,
        image_id: st.editing.image_id || null,
      };
      e.target.disabled = true;
      try {
        if (prize) await api(`/prizes/${prize.id}`, "PUT", payload);
        else await api("/prizes", "POST", payload);
        cache.editor = null;
        await load();
      } catch (err) {
        box.querySelector("[data-status]").textContent = `Ошибка: ${err.message}`;
        e.target.disabled = false;
      }
    });
    if (!restore) box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function bindBanner() {
    const form=root.querySelector("[data-config]");
    const q=s=>form.querySelector(s);
    const prev=q("[data-banner-prev]"),pic=prev.querySelector("img");
    const note=q("[data-upload-note]"),file=q("[data-banner-file]");
    const copy=note.cloneNode(false);
    copy.removeAttribute("data-upload-note");copy.removeAttribute("role");copy.className="kwa-muted";
    q("[data-upload-here]").after(copy);
    const reflect=new MutationObserver(()=>copy.textContent=note.textContent);
    reflect.observe(note,{childList:true});
    st.notice?.disconnect();st.notice=reflect;
    const defaults=bannerDefaults(st.data.config);
    const save=root.querySelector("[data-save-config]");
    const reset=q("[data-reset-banner]");
    const nativePreview=q("[data-native-preview]");
    function measure(){
      if(!nativePreview.hidden){
        q("[data-size]").textContent=(form.bn_visible.checked?"":"Скрыт на главной · ")+"Цвета и размеры задаёт тема магазина. Изображение и его настройки сохраняются.";
        return;
      }
      if(!prev.offsetWidth)return;
      q("[data-size]").textContent=(form.bn_visible.checked?"":"Скрыт на главной · ")+
        "Карточка "+prev.offsetWidth+" × "+prev.offsetHeight+" px · изображение "+pic.offsetWidth+" × "+pic.offsetHeight+" px";
    }
    const observer=new ResizeObserver(measure);observer.observe(prev);
    st.observer?.disconnect();st.observer=observer;
    function preview(){
      const o=getOptions(form);
      const id=form.banner_image_id.value;
      const src=id?BANNER_URL+id:LOGO_SRC;
      const native=o.layout==="native";
      nativePreview.hidden=!native;
      prev.hidden=native;
      q("[data-upload-here]").parentElement.hidden=native;
      q("[data-upload]").parentElement.hidden=native;
      note.hidden=native;
      q("[data-screen]").style.width=q("[data-preview-width]").value+"px";
      for(const heading of form.querySelectorAll("[data-banner-fields] .kwa-heading"))heading.hidden=native;
      for(const input of form.querySelectorAll("[data-banner-fields] [name^=bn_]")){
        const hide=native && !["bn_visible","bn_layout","bn_caption"].includes(input.name);
        input.closest(".admin-setting").hidden=hide;
        if(hide && !input.validity.valid)input.value=defaults[input.name.slice(3)];
      }
      if(native){
        nativePreview.querySelector("strong").textContent=form.elements.title.value || "Колесо удачи";
        nativePreview.querySelector("small").textContent=o.caption || "Доступно вращений: 1";
        measure();
        return;
      }
      if(pic.getAttribute("src")!==src)pic.src=src;
      q("[data-banner-clear]").hidden=!id;
      prev.querySelector("span").textContent=o.caption||"Доступно вращений: 1";
      prev.querySelector("button").textContent=o.action||"Крутить";
      for(const [key,hide] of Object.entries({height:o.ratio!=="fixed",quality:o.format==="png",align:o.width===100,
        x:o.fit==="fill"||o.ratio==="auto",y:o.fit==="fill"||o.ratio==="auto",
        showText:o.layout==="image",showButton:o.layout==="image",caption:o.layout==="image"||!o.showText,
        text:o.layout==="image"||!o.showText,font:o.layout==="image"||!o.showText,
        action:o.layout==="image"||!o.showButton,button:o.layout==="image"||!o.showButton,buttonText:o.layout==="image"||!o.showButton})){
        const field=form.elements["bn_"+key];
        field.closest(".admin-setting").hidden=hide;
        if(hide && !field.validity.valid) field.value=defaults[key];
      }
      paintBanner(prev,o,true);
      if(!cache.bannerChanged && !Object.keys(st.data.config.banner_options||{}).length){
        const full=id && st.data.config.banner_fill;
        prev.style.background="radial-gradient(90% 130% at 50% -15%,rgba(255,150,40,.45),transparent 62%),linear-gradient(165deg,#2a1107,#0e0805)";
        prev.style.padding=full?"0 0 14px":"14px 16px";
        prev.style.gap=full?"10px":"6px";
        prev.querySelector(".kw-banner-row").style.padding=full?"0 16px":"0";
        if(!full){pic.style.maxWidth="360px";pic.style.maxHeight="190px";pic.style.filter="drop-shadow(0 6px 12px rgba(0,0,0,.4))"}
      }
      measure();
    }
    pic.onerror=()=>{if(pic.src!==LOGO_SRC){pic.src=LOGO_SRC;note.textContent="Не удалось загрузить баннер. Показан логотип."}};
    form.addEventListener("preview",preview);
    for(const type of ["input","change"])form.addEventListener(type,e=>{
      if(e.target.name?.startsWith("bn_"))cache.bannerChanged=true;
      else if(e.target.name && !["btn_bg","btn_text","title"].includes(e.target.name))return;
      preview();
    });
    reset.onclick=()=>{
      for(const [k,v] of Object.entries(defaults)){
        const input=form.elements["bn_"+k];
        if(input.type==="checkbox"){input.checked=v;input.dispatchEvent(new Event("change"))}
        else {
          input.value=v;
          if(input.type==="color") input.dispatchEvent(new Event("input"));
        }
      }
      cache.bannerChanged=true;
      form.dispatchEvent(new Event("change"));
    };
    q("[data-upload]").onclick=()=>{
      if(form.bn_resolution.reportValidity() && form.bn_quality.reportValidity()) file.click();
    };
    q("[data-upload-here]").onclick=()=>q("[data-upload]").click();
    file.onchange=async()=>{
      if(!file.files[0])return;
      const targets=[save,q("[data-upload-here]"),q("[data-upload]"),q("[data-banner-clear]"),reset];
      targets.forEach(el=>el.disabled=true);
      note.textContent="Загрузка…";
      try{
        const data=await resizeBanner(file.files[0],getOptions(form));
        const result=await api("/images","POST",{data});
        if(st.disposed||!form.isConnected)return;
        form.banner_image_id.value=result.image_id;
        cache.bannerChanged=true;
        form.dispatchEvent(new Event("change"));
        note.textContent="Файл загружен · "+Math.ceil(data.length*.75/1024)+" КБ. Сохраните настройки.";
      }catch(e){note.textContent=e.message}
      finally{file.value="";targets.forEach(el=>el.disabled=false)}
    };
    q("[data-banner-clear]").onclick=()=>{
      form.banner_image_id.value="";cache.bannerChanged=true;
      form.dispatchEvent(new Event("change"));note.textContent="Выбран стандартный логотип.";
    };
    preview();
  }
  async function addStarter() {
    if (!confirm("Добавить стартовый набор из 15 призов с картинками? Призы с уже существующими названиями будут пропущены, остальные призы не изменятся.")) return;
    try {
      const res = await api("/presets/starter", "POST", {});
      alert(`Добавлено призов: ${res.added}. Пропущено (уже есть): ${res.skipped}.`);
      await load();
    } catch (err) {
      alert(err.message);
    }
  }

  async function removePrize(id) {
    if (!confirm("Удалить приз? История выигрышей сохранится.")) return;
    try {
      await api(`/prizes/${id}`, "DELETE");
      await load();
    } catch (err) {
      alert(err.message);
    }
  }

  const LEVEL_LABEL = { debug: "debug", info: "info", warn: "warn", error: "error" };

  function shortDetail(detail) {
    const keys = Object.keys(detail || {});
    if (!keys.length) return "";
    const raw = JSON.stringify(detail);
    return raw.length > 140 ? raw.slice(0, 140) + "…" : raw;
  }

  async function loadLog() {
    const box = root.querySelector("[data-log-body]");
    if (!box) return;
    const level = root.querySelector("[data-log-level]").value;
    try {
      const res = await api(`/logs?limit=100${level ? `&level=${level}` : ""}`);
      const counts = res.counts || {};
      root.querySelector("[data-log-counts]").textContent =
        `ошибок: ${counts.error || 0} · предупреждений: ${counts.warn || 0} · всего записей: ${Object.values(counts).reduce((a, b) => a + b, 0)}`;
      box.innerHTML = res.rows.length
        ? `<table class="kwa-table kwa-log"><tr><th>Когда</th><th>Уровень</th><th>Событие</th><th>Пользователь</th><th>Детали</th></tr>${res.rows
            .map(
              (r) => `<tr><td>${new Date(r.at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</td>
                <td><span class="kwa-lvl ${esc(r.level)}">${esc(LEVEL_LABEL[r.level] || r.level)}</span></td>
                <td>${esc(r.event)}${r.status ? `<br><span class="kwa-muted">${esc(r.status)} ${esc(r.path || "")}</span>` : ""}</td>
                <td>${esc(r.user_id ?? "")}</td>
                <td><code>${esc(shortDetail(r.detail))}</code></td></tr>`
            )
            .join("")}</table>`
        : `<p class="kwa-muted">Записей нет</p>`;
    } catch (err) {
      box.innerHTML = `<p class="kwa-muted">Не удалось загрузить журнал: ${esc(err.message)}</p>`;
    }
  }

  async function fetchReport() {
    const mask = root.querySelector("[data-log-mask]").checked ? "1" : "0";
    const res = await fetch(`${API}/logs/download?mask=${mask}`, { credentials: "same-origin", headers: { Accept: "text/plain" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const disposition = res.headers.get("Content-Disposition") || "";
    const name = (disposition.match(/filename="([^"]+)"/) || [])[1] || "kiro-wheel-log.txt";
    return { text: await res.text(), name };
  }

  function showText(report, note) {
    const area = root.querySelector("[data-log-text]");
    area.hidden = false;
    area.value = report;
    area.focus();
    area.select();
    root.querySelector("[data-log-msg]").textContent = note;
  }

  function bindLog() {
    const msg = root.querySelector("[data-log-msg]");
    const level = root.querySelector("[data-log-level]");
    level.value = cache.logLevel || "";
    level.addEventListener("change", () => {
      cache.logLevel = level.value;
      loadLog();
    });
    root.querySelector("[data-log-refresh]").addEventListener("click", loadLog);
    root.querySelector("[data-log-download]").addEventListener("click", async (e) => {
      e.target.disabled = true;
      try {
        const { text, name } = await fetchReport();
        const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        msg.textContent = `Файл ${name} сохранён. Отправьте его разработчику.`;
      } catch (err) {
        msg.textContent = `Не удалось скачать: ${err.message}`;
      }
      e.target.disabled = false;
    });
    root.querySelector("[data-log-copy]").addEventListener("click", async (e) => {
      e.target.disabled = true;
      try {
        const { text } = await fetchReport();
        try {
          await navigator.clipboard.writeText(text);
          msg.textContent = "Журнал скопирован. Вставьте его в сообщение разработчику.";
        } catch {
          showText(text, "Скопируйте текст ниже вручную (Ctrl+C) и отправьте разработчику.");
        }
      } catch (err) {
        msg.textContent = `Не удалось получить журнал: ${err.message}`;
      }
      e.target.disabled = false;
    });
    root.querySelector("[data-log-clear]").addEventListener("click", async (e) => {
      if (!confirm("Очистить журнал плагина? Это не влияет на призы и вращения игроков.")) return;
      e.target.disabled = true;
      try {
        const res = await api("/logs/clear", "POST", {});
        msg.textContent = `Удалено записей: ${res.removed}`;
        await loadLog();
      } catch (err) {
        msg.textContent = err.message;
      }
      e.target.disabled = false;
    });
    loadLog();
  }

  const fmtDate = (iso) =>
    new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
  const plural = (n, a, b, c) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c);

  function bulkBody(extra) {
    const q = (sel) => root.querySelector(sel);
    const audience = q("[data-bulk-audience]").value;
    return {
      audience,
      spins: Number(q("[data-bulk-spins]").value),
      comment: q("[data-bulk-comment]").value.trim(),
      notify: q("[data-bulk-notify]").checked,
      ignore_cap: q("[data-bulk-ignorecap]").checked,
      refs: audience === "list" ? q("[data-bulk-refs]").value : [],
      ...extra,
    };
  }

  function bulkSummary(res) {
    const parts = [`подходит получателей: <b>${esc(res.matched)}</b>`];
    if (res.banned_skipped) parts.push(`заблокированных пропущено: ${esc(res.banned_skipped)}`);
    let html = parts.join(" · ");
    if (res.sample && res.sample.length) html += `<br>Например: ${res.sample.map(esc).join(", ")}${res.matched > res.sample.length ? "…" : ""}`;
    if (res.unresolved_count) {
      html += `<br><span style="color:#e5484d">Не найдено (${esc(res.unresolved_count)}): ${res.unresolved.map(esc).join(", ")}${res.unresolved_count > res.unresolved.length ? "…" : ""}</span>`;
    }
    return html;
  }

  async function loadBulkHistory() {
    const box = root.querySelector("[data-bulk-history]");
    if (!box) return;
    try {
      const res = await api("/spins/bulk/history");
      box.innerHTML = res.batches.length
        ? `<table class="kwa-table"><tr><th>Когда</th><th>Кому</th><th>Билетов</th><th>Подошло</th><th>Начислено</th><th>Комментарий</th></tr>${res.batches
            .map(
              (b) => `<tr><td>${esc(fmtDate(b.at))}</td><td>${esc(b.audience_label)}</td><td>${esc(b.spins)}</td><td>${esc(b.matched)}</td>
                <td>${esc(b.granted)}${b.skipped ? ` <span class="kwa-muted">(уже было: ${esc(b.skipped)})</span>` : ""}</td>
                <td class="kwa-muted">${esc(b.comment)}</td></tr>`
            )
            .join("")}</table>`
        : `<p class="kwa-muted">Массовых начислений ещё не было</p>`;
    } catch (err) {
      box.innerHTML = `<p class="kwa-muted">Не удалось загрузить историю: ${esc(err.message)}</p>`;
    }
  }

  function bindBulk() {
    const q = (sel) => root.querySelector(sel);
    const out = q("[data-bulk-out]");
    const form = q("[data-bulk-form]");
    const draft = cache.bulk || (cache.bulk = {});
    const fields = { audience: "[data-bulk-audience]", spins: "[data-bulk-spins]", comment: "[data-bulk-comment]", refs: "[data-bulk-refs]" };
    const checks = { notify: "[data-bulk-notify]", ignore_cap: "[data-bulk-ignorecap]" };
    for (const [k, sel] of Object.entries(fields)) if (draft[k] != null) q(sel).value = draft[k];
    for (const [k, sel] of Object.entries(checks)) if (draft[k] != null) q(sel).checked = draft[k];
    const syncRefs = () => (q("[data-bulk-refs-wrap]").hidden = q("[data-bulk-audience]").value !== "list");
    syncRefs();
    const keep = () => {
      for (const [k, sel] of Object.entries(fields)) draft[k] = q(sel).value;
      for (const [k, sel] of Object.entries(checks)) draft[k] = q(sel).checked;
      syncRefs();
    };
    form.addEventListener("input", keep);
    form.addEventListener("change", keep);

    q("[data-bulk-check]").addEventListener("click", async (e) => {
      e.target.disabled = true;
      out.textContent = "Считаю…";
      try {
        const res = await api("/spins/bulk", "POST", bulkBody({ dry_run: true }));
        out.innerHTML = `${bulkSummary(res)}<br>Всего будет начислено: <b>${esc(res.total_spins)}</b> ${plural(res.total_spins, "билет", "билета", "билетов")} (ничего не записано).`;
      } catch (err) {
        out.textContent = err.message;
      }
      e.target.disabled = false;
    });

    q("[data-bulk-run]").addEventListener("click", async (e) => {
      e.target.disabled = true;
      try {
        const body = bulkBody({});
        const plan = await api("/spins/bulk", "POST", { ...body, dry_run: true });
        if (!plan.matched) {
          out.innerHTML = `Нет получателей. ${bulkSummary(plan)}`;
          return;
        }
        const ask = `Начислить по ${body.spins} ${plural(body.spins, "билету", "билета", "билетов")} ${plan.matched} получателям?\nВсего: ${plan.total_spins} ${plural(plan.total_spins, "билет", "билета", "билетов")}.` +
          `${body.notify ? "\nКаждому уйдёт уведомление в Telegram." : ""}${body.ignore_cap ? "\nЛимит накопления игнорируется." : ""}`;
        if (!confirm(ask)) return;
        // The same request keeps the same batch id until it succeeds, so a retry after a network error cannot double-grant.
        const sig = JSON.stringify(body);
        if (!cache.bulkBatch || cache.bulkBatch.sig !== sig) {
          cache.bulkBatch = { sig, id: Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("") };
        }
        out.textContent = "Начисляю…";
        const res = await api("/spins/bulk", "POST", { ...body, batch_id: cache.bulkBatch.id });
        cache.bulkBatch = null;
        out.innerHTML = `Готово. Подошло: <b>${esc(res.matched)}</b> · начислено: <b>${esc(res.granted)}</b>` +
          `${res.already ? ` · уже было начислено ранее: ${esc(res.already)}` : ""}` +
          `${res.clipped ? ` · часть билетов обрезана лимитом накопления: ${esc(res.clipped)} чел.` : ""}` +
          `${res.notify ? "<br>Уведомления отправляются в фоне (около 15 в секунду)." : ""}` +
          `${res.unresolved_count ? `<br>${bulkSummary({ matched: res.matched, unresolved: res.unresolved, unresolved_count: res.unresolved_count, sample: [] })}` : ""}`;
        await loadBulkHistory();
      } catch (err) {
        out.textContent = `${err.message}${cache.bulkBatch ? ". Можно нажать «Начислить» ещё раз: повтор безопасен." : ""}`;
      } finally {
        e.target.disabled = false;
      }
    });
    loadBulkHistory();
  }

  async function loadPromo() {
    const box = root.querySelector("[data-promo-body]");
    if (!box) return;
    try {
      const res = await api("/promo");
      cache.promos = res.promos;
      box.innerHTML = res.promos.length
        ? `<table class="kwa-table"><tr><th>Код</th><th>Билетов</th><th>Лимит</th><th>Активна</th><th>Активаций</th><th>Начислено</th><th></th></tr>${res.promos
            .map(
              (m) => `<tr${m.active ? "" : ' class="kwa-off"'}><td><code>${esc(m.code)}</code>${m.note ? `<br><span class="kwa-muted">${esc(m.note)}</span>` : ""}
                ${m.in_shop ? "" : `<br><span style="color:#e5484d">Кода нет в Минишопе: билеты не начисляются</span>`}</td>
                <td>${esc(m.spins)}</td><td class="kwa-muted">${m.ignore_cap ? "игнорируется" : "действует"}</td>
                <td><input type="checkbox" data-promo-toggle="${esc(m.code)}" ${m.active ? "checked" : ""}></td>
                <td>${esc(m.activations)}</td><td>${esc(m.granted)}</td>
                <td style="white-space:nowrap"><button type="button" class="admin-btn kwa-btn" data-promo-edit="${esc(m.code)}">Изменить</button>
                <button type="button" class="admin-btn kwa-btn kwa-danger" data-promo-del="${esc(m.code)}">✕</button></td></tr>`
            )
            .join("")}</table>`
        : `<p class="kwa-muted">Привязок пока нет</p>`;
      box.querySelectorAll("[data-promo-toggle]").forEach((cb) =>
        cb.addEventListener("change", async () => {
          const m = cache.promos.find((x) => x.code === cb.dataset.promoToggle);
          try {
            await api("/promo", "POST", { ...m, active: cb.checked });
          } catch (err) {
            alert(err.message);
          }
          loadPromo();
        })
      );
      box.querySelectorAll("[data-promo-edit]").forEach((b) =>
        b.addEventListener("click", () => {
          const m = cache.promos.find((x) => x.code === b.dataset.promoEdit);
          const q = (sel) => root.querySelector(sel);
          q("[data-promo-code]").value = m.code;
          q("[data-promo-spins]").value = m.spins;
          q("[data-promo-note]").value = m.note || "";
          q("[data-promo-ignorecap]").checked = m.ignore_cap;
          q("[data-promo-active]").checked = m.active;
          q("[data-promo-code]").focus();
        })
      );
      box.querySelectorAll("[data-promo-del]").forEach((b) =>
        b.addEventListener("click", async () => {
          if (!confirm(`Отвязать код ${b.dataset.promoDel}? Уже начисленные билеты останутся, сам код в Минишопе не меняется.`)) return;
          try {
            await api(`/promo/${encodeURIComponent(b.dataset.promoDel)}`, "DELETE");
          } catch (err) {
            alert(err.message);
          }
          loadPromo();
        })
      );
    } catch (err) {
      box.innerHTML = `<p class="kwa-muted">Не удалось загрузить привязки: ${esc(err.message)}</p>`;
    }
  }

  function bindPromo() {
    const q = (sel) => root.querySelector(sel);
    q("[data-promo-save]").addEventListener("click", async (e) => {
      const code = q("[data-promo-code]").value.trim();
      if (!code) return;
      e.target.disabled = true;
      try {
        await api("/promo", "POST", {
          code,
          spins: Number(q("[data-promo-spins]").value),
          note: q("[data-promo-note]").value.trim(),
          ignore_cap: q("[data-promo-ignorecap]").checked,
          active: q("[data-promo-active]").checked,
        });
        q("[data-promo-code]").value = "";
        q("[data-promo-note]").value = "";
        await loadPromo();
      } catch (err) {
        alert(err.message);
      }
      e.target.disabled = false;
    });
    loadPromo();
  }

  async function grantSpins(e) {
    const user = root.querySelector("[data-grant-user]").value.trim();
    const spins = root.querySelector("[data-grant-count]").value;
    if (!user) return;
    e.target.disabled = true;
    try {
      const res = await api("/spins", "POST", { user, spins: Number(spins) });
      alert(`Выдано ${res.spins} вращ. пользователю ${res.user_id}`);
    } catch (err) {
      alert(err.message);
    }
    e.target.disabled = false;
  }

  if (cache.data && Date.now() - cache.at < 120000) {
    // Re-created by the host: show the same data and drafts instantly, without reload flicker.
    st.data = cache.data;
    cache.tariffs = st.data.tariffs || cache.tariffs;
    render();
  } else {
    load();
  }
  return st;
}

export function mountView(view, target) {
  return mountSettings(target);
}

export function updateView() {
  // Admin shell props (language, feature flags) do not affect this view. Without this hook
  // the host re-mounts the module on every prop change and wipes unsaved form input.
}

export function unmountView(instance) {
  if (!instance) return;
  instance.disposed = true;
  instance.observer?.disconnect();
  instance.notice?.disconnect();
  instance.root.remove();
}
