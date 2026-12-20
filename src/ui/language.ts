import { createContext, useContext } from 'react';
import { parsePrice, price } from '../core/format.ts';

export type Language = 'en' | 'ru';
export const Locale = createContext<Language>('en');
export function initialLanguage(): Language {
  try {
    const stored = localStorage.getItem('pv-language');
    if (stored === 'ru' || stored === 'en') return stored;
  } catch {
    /* Storage can be disabled. Keep the choice for this tab. */
  }
  return navigator.language.startsWith('ru') ? 'ru' : 'en';
}
export function useText() {
  const lang = useContext(Locale);
  const ru = lang === 'ru';
  const t = (en: string, russian: string) => (ru ? russian : en);
  return { lang, ru, t, message: (s: string) => translate(s, lang) };
}
export const amount = (cents: string, lang: Language) =>
  lang === 'ru' ? price(cents).replaceAll(',', '\u202f').replace('.', ',') : price(cents);

// Never let a grouping character turn a decimal fraction into a whole amount.
export function localCents(input: string, lang: Language) {
  if (lang === 'ru' && /^\d+,\d{1,2}$/.test(input)) return parsePrice(input.replace(',', '.'));
  return parsePrice(input);
}

// Only diagnostics the example service can return are safe to use as a heading.
// The wider translation table also contains affirmative verification messages.
const exampleErrors = {
  'The example is temporarily unavailable.': 'Пример временно недоступен.',
  'Could not read the example data.': 'Не удалось прочитать данные примера.',
  'Example history unavailable. Check the two signed records.':
    'История примера недоступна. Проверьте обе подписанные записи.',
  'This vault is only available on its own local origin.': 'Откройте журнал по его локальному адресу.',
  'Method not allowed.': 'Эта операция недоступна.',
  'Too many requests. Wait one minute.': 'Слишком много запросов. Подождите минуту.',
  'Example file not installed.': 'Файл примера отсутствует. Проверьте установку.',
  'Not found.': 'Файл не найден.',
  'Vault unavailable.': 'Журнал недоступен.',
  'Vault unavailable. Check your local setup.': 'Журнал недоступен. Проверьте локальную установку.',
  'Check already running or rate limited.': 'Проверка уже идёт. Попробуйте чуть позже.',
  'No parameters allowed.': 'Дополнительные параметры не принимаются.',
  'Block check unavailable.': 'Проверка блоков недоступна.',
  'Invalid scan metadata.': 'Неверные данные снимка.',
};
export function isExampleError(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(exampleErrors, value);
}

const errors: Record<string, string> = {
  ...exampleErrors,
  'Newer check in progress. Review the latest result.':
    'Идёт новая проверка. Дождитесь последнего результата.',
  'Invalid payment mode.': 'Неверно выбран режим оплаты.',
  'PV_SOURCE must be rocks or fastz.': 'Для PV_SOURCE допустимы rocks или fastz.',
  'Set PV_MANIFEST and PV_VIEW_KEY_FILE to the two local reader files.':
    'Укажите пути к файлам профиля и входящего ключа в PV_MANIFEST и PV_VIEW_KEY_FILE.',
  'No profile. Follow testnet setup in docs/LIVE.md.':
    'Нет профиля. Настройте testnet по инструкции в docs/LIVE.md.',
  'Configuration and manifest networks differ.': 'В настройках и манифесте указаны разные сети.',
  'File too large. Select a single JSON record.': 'Файл слишком большой. Выберите одну запись в JSON.',
  'Invalid hexadecimal field.': 'Неверное шестнадцатеричное значение.',
  'Invalid Ed25519 signature encoding.': 'Неверный формат подписи Ed25519.',
  'Memo exceeds 512 bytes.': 'Сообщение длиннее 512 байт.',
  'Bad memo length.': 'Неверная длина сообщения.',
  'Not a PV1 memo.': 'Нужно сообщение формата PV1.',
  'Foreign profile or network.': 'Другой профиль или сеть.',
  'Noncanonical memo.': 'Нарушен формат подписанного сообщения.',
  'Unexpected error.': 'Непредвиденная ошибка. Проверьте данные и повторите.',
  'Pending record signature mismatch.': 'Подпись ожидающей записи не совпала.',
  'Unable to confirm a fresh scan. Cached records may be out of date. Check your connection and the viewing file.':
    'Свежих данных нет. Сохранённые записи могли устареть. Проверьте подключение и файл входящего ключа.',
  'Session changed. Refresh before continuing.': 'Сеанс изменился. Обновите страницу.',
  'JSON required.': 'Нужны данные в формате JSON.',
  'Body too large.': 'Запрос слишком большой.',
  'File too large.': 'Файл слишком большой.',
  'Please wait before scanning again.': 'Подождите перед повторным сканированием.',
  'Scan takes no parameters.': 'Сканирование запускается без параметров.',
  'No such action.': 'Действие недоступно.',
  'Too many changes. Wait one minute.': 'Слишком много изменений. Подождите минуту.',
  'Unable to finish. Check the ledger, connection and local payer.':
    'Не удалось завершить. Проверьте журнал, сеть и локальный кошелёк.',
  'Examples are isolated from live scans.': 'Пример можно открыть только в локальном режиме.',
  'Run npm run build before serving.': 'Сначала соберите приложение командой npm run build.',
  'Incomplete testnet scan.': 'Сканирование testnet неполное.',
  'Read-only profile.': 'Этот профиль доступен только для чтения.',
  'Wrong network or profile.': 'Выбрана другая сеть или профиль.',
  'Number already reserved. Refresh the ledger.': 'Номер уже занят. Обновите журнал.',
  'Ledger changed. Prepare a fresh recovery file.':
    'Журнал изменился. Создайте новый файл восстановления.',
  'An earlier submission needs attention. Check your ledger.':
    'Проверьте в журнале предыдущую отправку.',
  'Choose a later observation time. Live transfers need time to confirm.':
    'Выберите более поздний срок. Подтверждение в сети требует времени.',
  'Number already reserved. Check your ledger.': 'Номер уже занят. Проверьте журнал.',
  'Transfer state unknown. Check the ledger and payer. Do not pay again.':
    'Состояние перевода неизвестно. Проверьте журнал и кошелёк. Не платите повторно.',
  'Wrong profile.': 'Другой профиль.',
  'The observation time has not arrived.': 'Срок прогноза ещё не наступил.',
  'Recovery does not match one confirmed record.':
    'Файл не соответствует единственной подтверждённой записи.',
  'Publication is locked.': 'Раскрытие пока недоступно.',
  'Use the dedicated shielded testnet receiver.': 'Укажите выделенный защищённый адрес testnet.',
  'Use the dedicated testnet payer with cookie auth.':
    'Нужен отдельный кошелёк testnet с авторизацией по cookie.',
  'Unknown network or upgrade. Payment disabled.':
    'Неизвестная сеть или версия протокола. Платежи отключены.',
  'Testnet payer is catching up. Wait for it to sync.': 'Дождитесь синхронизации кошелька testnet.',
  'Fund the dedicated testnet payer and wait for confirmations.':
    'Проверьте тестовый баланс выделенного кошелька и дождитесь подтверждений.',
  'Dedicated testnet receiver required.': 'Нужен выделенный адрес testnet.',
  'No broadcast receipt. Check the wallet before doing anything else.':
    'Нет квитанции отправки. Сначала проверьте кошелёк.',
  'Cannot sign for another profile.': 'Нельзя подписывать записи другого профиля.',
  'Build the reader with npm run scanner first.': 'Сначала соберите сканер командой npm run scanner.',
  'Signed content matches. Chain inclusion and completeness require a live scan.':
    'Содержимое совпадает. Для проверки блока и полноты нужна сеть.',
  'The signed prediction matches the record mined before its deadline.':
    'Подписанный прогноз совпал с записью, включённой в блок до срока.',
  'fetch failed': 'Не удалось получить данные. Проверьте подключение.',
  'QR unavailable. Copy the payment request instead.':
    'Не удалось создать QR. Скопируйте запрос оплаты.',
  'Recovery mismatch. Select the original file for this record.':
    'Файл не совпал. Откройте оригинал для этой записи.',
  'This number is no longer next. Check the ledger for an existing record.':
    'Этот номер уже не следующий. Проверьте журнал.',

  'Connection lost. No live status or payments until you reconnect.':
    'Нет связи. До подключения нельзя проверить сеть или отправить платёж.',
  'Cannot reach the local vault. Check the service, then refresh the ledger before trying again.':
    'Локальный сервис недоступен. Проверьте его и обновите журнал.',
  'Unexpected file format or extra fields.': 'Неверный формат файла или лишние поля.',
  'Invalid JSON. Select a PredictionVault file.': 'Ошибка JSON. Выберите файл PredictionVault.',
  'Invalid JSON. Select a saved scan or a signed list.':
    'Ошибка JSON. Выберите снимок или подписанный список.',
  'Select a scan or signed list smaller than 8 MiB.':
    'Размер снимка или списка должен быть меньше 8 МиБ.',
  'File is too large. Select a single record or profile.':
    'Файл слишком большой. Выберите одну запись или профиль.',
  'Enter a positive USD price with at most two decimals.':
    'Введите положительную цену в USD, до двух знаков после запятой.',
  'Price must be above zero.': 'Цена должна быть больше нуля.',
  'Choose a future observation time.': 'Укажите время наблюдения в будущем.',
  'Use whole seconds in UTC, ending in Z.': 'Время должно быть в UTC, с целыми секундами и Z в конце.',
  'Choose a real UTC date and time.': 'Проверьте дату и время в UTC.',
  'Invalid profile format.': 'Неверный формат профиля.',
  'Unexpected network or receiver.': 'Другая сеть или получатель.',
  'Profile fingerprint mismatch. Check the key and scan start.':
    'Отпечаток не совпал. Проверьте ключ и начальный блок.',
  'Profile changed. Check the pinned fingerprint and signing key.':
    'Профиль изменился. Сверьте сохранённый отпечаток и ключ подписи.',
  'Wrong network or format.': 'Неверная сеть или формат.',
  'Invalid profile or previous digest.': 'Неверный профиль или отпечаток предыдущей записи.',
  'Invalid record number.': 'Неверный номер записи.',
  'Unknown asset. Use its uppercase symbol.':
    'Неизвестный актив. Символ должен быть в верхнем регистре.',
  'Unknown currency or direction.': 'Неизвестная валюта или условие.',
  'Use positive, whole USD cents.': 'Укажите целое положительное число центов.',
  'Use the original file. All values must be strings.': 'Нужен исходный файл со строковыми значениями.',
  'Invalid recovery salt.': 'Неверная соль в файле восстановления.',
  'Use at most 120 characters on one line.': 'Одна строка, до 120 знаков.',
  'Wrong incoming key or receiver.': 'Другой входящий ключ или получатель.',
  'Network mismatch.': 'Сети не совпадают.',
  'No authenticated memo for this number.': 'Для этого номера нет сообщения с верной подписью.',
  'Commitment mismatch. The disclosed fields do not match the signed digest.':
    'Раскрытые данные расходятся с подписанным отпечатком.',
  'Too close to the deadline to establish timing.':
    'Блок слишком близок к сроку. Порядок событий не подтверждён.',
  'No block before the deadline.': 'До срока нет подтверждённого блока.',
  'Incomplete scan, stale tip or wrong source.':
    'Проверка неполная, данные устарели или источник не совпал.',
  'No scan available yet.': 'Результат сканирования пока недоступен.',
  'A fresh, continuous series is required before sealing.':
    'Сначала заново проверьте непрерывность серии.',
  'Wrong profile or network for this disclosure.': 'У раскрытия другой профиль или сеть.',
  'No fresh scan. Check the network and try again.': 'Нет свежих данных. Проверьте сеть и повторите.',
  'This profile differs from the configured inbox. Check the fingerprint or use a matching watch-only reader.':
    'Профиль не совпадает с настроенным получателем. Сверьте отпечаток и режим чтения.',
  'Profile changed between scans.': 'Между проверками сменился профиль.',
  'Choose a scan snapshot from a testnet receipt.': 'Выберите снимок testnet из квитанции.',
  'Choose the signed list exported from Ledger.': 'Выберите подписанный список из журнала.',
  'This file does not match your draft. Reopen the copy you just saved.':
    'Файл не совпадает с черновиком. Откройте сохранённую копию.',
  'Allow at least 90 seconds for testnet. We suggest 15 minutes or longer.':
    'Оставьте не менее 90 секунд для testnet. Лучше выбрать 15 минут или больше.',
  'Published content differs from the signed record.':
    'Опубликованные данные отличаются от подписанной записи.',
  'Invalid public fields.': 'Ошибка в открытых полях.',
  'Invalid commitment.': 'Неверный отпечаток записи.',
  'Invalid author signature.': 'Подпись автора неверна.',
};
export function translate(s: string, lang: Language) {
  if (!s || lang === 'en') return s;
  if (Object.hasOwn(errors, s)) return errors[s];
  if (s.startsWith('Zcash scan failed.'))
    return 'Сканирование Zcash не удалось. Проверьте сеть и файл входящего ключа testnet.';
  return s
    .replace(/Gap before #(\d+)\. Expected #(\d+)\./g, 'Перед № $1 пропуск. Ожидался № $2.')
    .replace(/Inconsistent block details at height /g, 'Разные данные блока на высоте ')
    .replace(/Conflicting output for #/g, 'Несовместимые данные выхода у № ')
    .replace(/Testnet wallet RPC declined the request/g, 'Кошелёк testnet отклонил запрос')
    .replace(/Broken previous commitment at #/g, 'Нарушена связь с предыдущей записью у № ')
    .replace(/Conflicting signed headers at #/g, 'Несколько разных подписанных записей под № ')
    .replace(/Unconfirmed #/g, 'Нет подтверждения у № ')
    .replace(/Reversed block order at #/g, 'Нарушен порядок блоков у № ')
    .replace(/Invalid inclusion data for #/g, 'Неверные данные блока у № ');
}
