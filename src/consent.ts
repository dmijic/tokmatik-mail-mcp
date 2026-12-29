import { config } from "./config.js";

export function consent(isCodex: boolean, nonce: string, remembered: boolean, retry = false) {
  const hr = config.UI_LANGUAGE === "hr";
  const t = (en: string, local: string) => (hr ? local : en);
  const label = isCodex ? "Codex" : "ChatGPT";
  const client = isCodex ? config.CODEX_CLIENT_ID : config.CHATGPT_CLIENT_ID;
  return page(`<h1>${t("Connect", "Poveži")} ${label}</h1>
<p>${t("Continue only if you started this request in", "Nastavi samo ako si upravo pokrenuo povezivanje u aplikaciji")} ${label}.</p>
${retry ? `<p class="error" role="alert">${t("Owner key did not match. Check your saved value. You can try once more within the original five minutes.", "Vlasnički ključ se ne podudara. Provjeri spremljenu vrijednost. Možeš pokušati još jednom unutar izvornih pet minuta.")}</p>` : `<small>${t("Approve within 5 minutes. If this form expires, restart in the app.", "Potvrdi u roku od 5 minuta. Nakon isteka pokreni novo povezivanje u aplikaciji.")}</small>`}
<div class="row"><span aria-hidden="true">✓</span><div><b>${t("Read email and attachments", "Čitanje pošte i privitaka")}</b><small>${t("No sending, deleting or marking as read.", "Bez slanja, brisanja i označavanja pročitanim.")}</small></div></div>
<form action="/approve" method="post"><input type="hidden" name="nonce" value="${nonce}">
${
  remembered
    ? `<p>${t("This browser is verified.", "Ovaj preglednik je potvrđen.")}</p>`
    : `<label>${t("Owner key", "Vlasnički ključ")}<input name="key" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" required minlength="32" maxlength="128"></label>
<small>${t("Use only the OWNER_KEY value, without quotes or extra spaces. Never enter your email password.", "Unesi samo vrijednost OWNER_KEY, bez navodnika i dodatnih razmaka. Nemoj unositi lozinku e-pošte.")}</small>
<label class="check"><input type="checkbox" name="remember" value="yes">${t("Remember this private browser for 7 days", "Zapamti ovaj privatni preglednik 7 dana")}</label>`
}
<button type="submit">${t("Approve read access", "Odobri čitanje")} →</button>
${remembered ? `<button class="secondary" name="forget" value="yes" type="submit">${t("Forget this browser and cancel", "Zaboravi ovaj preglednik i odustani")}</button>` : ""}
</form><footer><small><code>${client}</code> · mail.read</small><small>${t("Close this tab to cancel.", "Za odustajanje zatvori karticu.")}</small></footer>`);
}
export function denied(reason: "key" | "browser") {
  const hr = config.UI_LANGUAGE === "hr";
  const title =
    reason === "key"
      ? hr
        ? "Ključ nije prihvaćen"
        : "Key not accepted"
      : hr
        ? "Preglednik nije potvrđen"
        : "Browser verification failed";
  const detail =
    reason === "key"
      ? hr
        ? "Provjeri spremljeni OWNER_KEY u upravitelju lozinki."
        : "Check the saved OWNER_KEY in your password manager."
      : hr
        ? "Koristi istu karticu i preglednik. Otvori obrazac izravno iz aplikacije."
        : "Use the same tab and browser. Open the form directly from your client.";
  return page(
    `<h1>${title}</h1><p>${detail}</p><div class="row">${hr ? "Pristup nije odobren. Pokreni novo povezivanje iz aplikacije." : "Access was denied. Start a new connection from your client."}</div>`,
  );
}
export function expired() {
  return page(
    config.UI_LANGUAGE === "hr"
      ? `<h1>Obrazac više ne vrijedi</h1><p>Zahtjev je istekao, već je iskorišten ili preglednik nije poslao kolačić. Pristup nije odobren.</p><div class="row">Vrati se u ChatGPT ili Codex i ponovno pokreni povezivanje. Potvrdi novi obrazac unutar 5 minuta.</div><small>Nemoj osvježavati ovu stranicu ni ponovno slati stari obrazac.</small>`
      : `<h1>Approval form unavailable</h1><p>This form expired, was already used or is missing its cookie. No access was granted.</p><div class="row">Start a new connection in ChatGPT or Codex and approve the new form within 5 minutes.</div><small>Do not refresh this page or resubmit the old form.</small>`,
  );
}
function page(body: string) {
  return `<!doctype html>
<html lang="${config.UI_LANGUAGE}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${config.UI_LANGUAGE === "hr" ? "Pristup" : "Access"} · TOKMATIK Mail</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;place-items:center;padding:24px 16px;background:radial-gradient(ellipse at 75% 0,#e3f3ec,transparent 58%),#f4f6f7;color:#172e32;font:16px/1.5 system-ui,sans-serif}
main{width:min(100%,456px);border:1px solid #dfe7e6;background:white;padding:clamp(22px,6vw,36px);border-radius:24px;box-shadow:0 12px 44px #123b3610}
header,.row,label.check{display:flex;align-items:center;gap:12px}
header{font-weight:750;letter-spacing:.04em;font-size:14px}svg{width:38px;height:38px}
h1{font-size:clamp(24px,6vw,30px);letter-spacing:-.035em;line-height:1.2;margin:26px 0 12px}
p,small{color:#50636a;margin:0}small{display:block;font-size:13px}
.row{margin:22px 0;padding:14px;border:1px solid #d3ebe1;border-radius:14px;background:#f1faf6;color:#086452;font-size:15px}
.error{background:#fff4ec;color:#883a13;border-left:3px solid #bd5825;padding:12px;margin:12px 0;font-size:14px}.row b{display:block}.row span{font-size:22px}label{display:block;font-weight:600;font-size:15px}
input[type=password]{width:100%;margin:7px 0;padding:12px;border:1px solid #95a9a7;border-radius:10px;font:inherit}
.check{margin:18px 0;font-weight:450;font-size:14px;cursor:pointer}input[type=checkbox]{width:18px;height:18px;margin:0;accent-color:#086452}
button{border:none;background:#086452;color:white;border-radius:12px;font:inherit;font-weight:650;cursor:pointer;width:100%;padding:13px;margin:4px 0 12px}
button:hover{background:#064c40}:focus-visible{outline:3px solid #30977b;outline-offset:3px}
.secondary,.secondary:hover{background:white;color:#086452;font-size:14px;text-decoration:underline;margin:0;padding:6px}
footer{text-align:center;margin-top:8px}code{overflow-wrap:anywhere}
</style></head>
<body><main><header><svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#086452"/><path d="M9 13h22v15H9z M9 13l11 9 11-9" fill="none" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg>TOKMATIK Mail</header>
${body}</main></body></html>`;
}
