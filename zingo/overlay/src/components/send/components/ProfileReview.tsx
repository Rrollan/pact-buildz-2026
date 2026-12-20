import React, { useEffect, useRef, useState } from "react";
import { FileCheckIcon, ShieldCheckIcon, TriangleAlertIcon } from "lucide-react";
import { useI18n } from "../../../i18n/i18n";
import { ProfileCheck, reviewZnsProfile } from "../../../utils/zns";
import Button from "../../ui/Button";
import styles from "./ProfileReview.module.css";

// Bundled public demo profile. Never take the trusted pin from a request.
const DEMO_PIN = "177555209048140fca40c6e835b9d839a2ca767ff4b1db1b68df7623e6c98edc";
type Action = "inspect" | "lookup" | "repeat";
const ProfileReview = () => {
  const { language } = useI18n();
  const [ru, setRu] = useState(language === "ru");
  const t = (en: string, russian: string) => (ru ? russian : en);
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, change] = useState("");
  const [file, select] = useState(false);
  const [pin, setPin] = useState(DEMO_PIN);
  const [result, setResult] = useState<ProfileCheck>();
  const [busy, wait] = useState(false);
  const [allow, consent] = useState(false);
  const serial = useRef(0);
  const inFlight = useRef(false);
  const current = result?.current;
  const binding = result?.binding;
  const matched = !!(result?.ok && current);
  const done = matched && !!result?.repeated;
  const blocked = !!result && !result.ok;

  function reset() {
    serial.current++;
    if (inFlight.current || matched) {
      // Revoke the main process's pending request and single-use recheck.
      void reviewZnsProfile("cancel", "", "", false).catch(() => undefined);
    }
    inFlight.current = false;
    wait(false);
    change("");
    select(false);
    setResult(undefined);
    consent(false);
  }
  useEffect(() => {
    if (!matched || !current) return undefined;
    const timer = setTimeout(
      () => {
        setResult({ ok: false, reason: "stale" });
        consent(false);
      },
      Math.max(0, current.checkedAt + 60_000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [matched, current]);
  const check = async (action: Action, raw = text) => {
    if (inFlight.current || (action !== "inspect" && !allow)) return;
    inFlight.current = true;
    const id = ++serial.current;
    wait(true);
    try {
      const next = await reviewZnsProfile(action, raw, pin, action !== "inspect" && allow);
      if (id === serial.current) {
        setResult(next);
        consent(false);
      }
    } catch {
      if (id === serial.current) setResult({ ok: false, reason: "offline" });
    } finally {
      if (id === serial.current) {
        inFlight.current = false;
        wait(false);
      }
    }
  };
  const problem = (code: string | undefined) => {
    switch (code) {
      case "changed":
        return t("Recipient changed. Do not proceed.", "Получатель изменился. Переход остановлен.");
      case "name":
        return t("Invalid or look-alike name. Use ASCII only.", "Недопустимое имя. Нужны символы ASCII.");
      case "address":
      case "network":
        return t("A valid shielded testnet recipient is required.", "Нужен действительный защищённый адрес testnet.");
      case "time":
      case "expired":
      case "stale":
        return t(
          "Expired review or unsynced source. Start again.",
          "Срок истёк или источник не синхронизирован. Начните заново.",
        );
      case "signature":
        return t("Invalid author signature. The request was changed.", "Подпись автора неверна. Запрос изменён.");
      case "profile":
      case "pin":
        return t(
          "Profile mismatch. Check the independent fingerprint.",
          "Профиль не совпал. Сверьте независимый отпечаток.",
        );
      case "registry":
        return t("Unexpected registry. Check the SDK version.", "Другой реестр. Проверьте версию SDK.");
      case "not-found":
        return t("No current registration on testnet.", "В testnet нет действующей регистрации.");
      case "unavailable":
      case "offline":
        return t("Testnet ZNS unavailable. No cached fallback.", "ZNS в testnet недоступен. Кэш не используется.");
      default:
        return t("Missing or malformed signed request.", "Нет корректной подписанной привязки.");
    }
  };
  return (
    <>
      <Button
        variant="secondary"
        icon={ShieldCheckIcon}
        onClick={() => {
          reset();
          ref.current?.showModal();
        }}
      >
        {t("Review PredictionVault recipient", "Проверить получателя PredictionVault")}
      </Button>
      <dialog className={styles.dialog} ref={ref} aria-label="PredictionVault ZNS" onClose={reset}>
        <div className={styles.top}>
          <strong>Zingo PC &nbsp; / &nbsp; ZNS &nbsp; · &nbsp; Testnet</strong>
          <span>PredictionVault</span>
          <Button variant="quiet" onClick={() => setRu(!ru)}>
            {ru ? "EN" : "RU"}
          </Button>
        </div>
        <h1>
          {blocked
            ? t("Review blocked", "Проверка остановлена")
            : done
              ? t("Recipient rechecked", "Получатель проверен повторно")
              : matched
                ? t("Current address matches", "Текущий адрес совпал")
                : t("Check the recipient", "Проверка получателя")}
        </h1>
        {blocked && (
          <p role="alert" className={styles.problem}>
            <TriangleAlertIcon size={21} />
            {problem(result?.reason)}
          </p>
        )}
        {!binding && !blocked && (
          <>
            <label>
              {t("Trusted profile fingerprint", "Доверенный отпечаток профиля")}
              <input
                spellCheck={false}
                disabled={busy}
                value={pin}
                onChange={(e) => {
                  serial.current++;
                  setPin(e.target.value);
                }}
                maxLength={64}
              />
            </label>
            <p>
              {t(
                "The supplied pin is for the demo only. For another author, obtain all 64 characters independently before opening a request.",
                "Указан отпечаток демо. Для другого автора сначала получите все 64 знака по независимому каналу.",
              )}
            </p>
            <div className={styles.load}>
              <input
                type="file"
                ref={input}
                hidden
                accept=".json,application/json"
                aria-label="PredictionVault JSON"
                onChange={async (e) => {
                  const chosen = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (!chosen) return;
                  const id = ++serial.current;
                  try {
                    if (chosen.size > 16384) throw Error();
                    const raw = await chosen.text();
                    if (id !== serial.current) return;
                    select(true);
                    change(raw);
                    void check("inspect", raw);
                  } catch {
                    if (id === serial.current) setResult({ ok: false, reason: "format" });
                  }
                }}
              />
              <Button variant="primary" icon={FileCheckIcon} disabled={busy} onClick={() => input.current?.click()}>
                {t("Open signed request", "Открыть подписанный запрос")}
              </Button>
              <span>{t("or paste the data link below", "или вставьте ссылку с данными")}</span>
            </div>
            {!file && (
              <label>
                {t("Local data link", "Локальная ссылка")}
                <textarea
                  placeholder="pv-zns:1:…"
                  spellCheck={false}
                  maxLength={16384}
                  value={text}
                  disabled={busy}
                  onChange={(e) => {
                    serial.current++;
                    change(e.target.value);
                  }}
                />
              </label>
            )}
            <p>
              {t(
                "This step checks the signature locally. No lookup or payment.",
                "Подпись проверяется локально. Сетевых запросов и платежей нет.",
              )}
            </p>
          </>
        )}
        {binding && (
          <>
            <div className={styles.profile}>
              <b>{binding.name}</b>
              <span>{t("Profile pinned · author signature valid", "Отпечаток совпал · подпись автора верна")}</span>
            </div>
            <div className={styles.pair}>
              <div>
                <strong>{t("Signed at issuance", "Подписано при выпуске")}</strong>
                <time>
                  {new Date(binding.issuedAt * 1000).toISOString().replace(".000Z", " UTC").replace("T", " ")}
                </time>
                <code>{binding.address}</code>
              </div>
              <div>
                <strong>light.zcash.me · testnet</strong>
                {current ? (
                  <>
                    <time>
                      {t("Block", "Блок")} {current.height} · {current.confirmations} {t("confirmations", "подтв.")}
                    </time>
                    <code>{current.address}</code>
                  </>
                ) : (
                  <p>{t("Awaiting permission for a fresh lookup.", "Для свежей проверки нужно согласие.")}</p>
                )}
              </div>
            </div>
            {current && (
              <p>
                {t("Registry pin matched · source tip", "Отпечаток реестра совпал · высота")} {current.tip} ·{" "}
                {new Date(current.checkedAt).toISOString().slice(11, 19)} UTC
              </p>
            )}
            <p className={styles.warning}>
              {binding.purpose === "demo" ? t("Public directory example. ", "Пример из открытого реестра. ") : ""}
              {t(
                "Name ownership is unproved. This statement does not date the forecast. No payment.",
                "Владение именем не доказано. Дата прогноза здесь не проверяется. Платежей нет.",
              )}
            </p>
            {!blocked && !done && (
              <>
                <p>
                  {t(
                    "Only after consent, Zingo sends status, list_names pages and status again to light.zcash.me. It sees your IP and timing. The name, forecasts and keys stay local.",
                    "После вашего согласия Zingo запросит у light.zcash.me статус (status), страницы list_names и снова status. Узел видит IP и время. Имя, прогнозы и ключи останутся у вас.",
                  )}
                </p>
                <label className={styles.consent}>
                  <input type="checkbox" disabled={busy} checked={allow} onChange={(e) => consent(e.target.checked)} />
                  {matched
                    ? t("Allow a second fresh lookup before continuing", "Разрешаю повторный поиск перед переходом")
                    : t("Allow lookup at light.zcash.me", "Разрешаю запрос к light.zcash.me")}
                </label>
              </>
            )}
          </>
        )}
        <div className={styles.buttons}>
          <Button variant="quiet" onClick={() => ref.current?.close()}>
            {busy || (binding && !blocked && !done)
              ? t("Cancel review", "Отменить проверку")
              : t("Close", "Закрыть")}
          </Button>
          {result && (
            <Button variant="secondary" disabled={busy} onClick={reset}>
              {t("Another request", "Другой запрос")}
            </Button>
          )}
          {!blocked && !done && (
            <Button
              variant="primary"
              busy={busy}
              disabled={!text || (!!binding && !allow)}
              onClick={() => check(!binding ? "inspect" : !current ? "lookup" : "repeat")}
            >
              {!binding
                ? t("Check signature", "Проверить подпись")
                : matched
                  ? t("Recheck & review", "Сверить повторно")
                  : t("Look up now", "Проверить сейчас")}
            </Button>
          )}
          {done && (
            <span className={styles.finished} role="status">
              {t("Review complete · no transaction", "Проверка завершена · транзакций нет")}
            </span>
          )}
        </div>
      </dialog>
    </>
  );
};

export default ProfileReview;
