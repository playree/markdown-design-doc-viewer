import ja from '../l10n/bundle.l10n.ja.json';
import { formatMessage, translatorFor, type Translate } from '../src/shared/l10n';

/** The translation of the texts into `lang`. */
export function translator(lang: 'en' | 'ja'): Translate {
  return lang === 'ja' ? translatorFor(ja) : formatMessage;
}
