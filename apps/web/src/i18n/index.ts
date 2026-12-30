import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { uk } from './uk';

// Only Ukrainian for now. All strings live in uk.ts so another language can be added
// without touching components.
void i18n.use(initReactI18next).init({
  lng: 'uk',
  fallbackLng: 'uk',
  resources: { uk: { translation: uk } },
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
