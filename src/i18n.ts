import i18n from "i18next"
import { initReactI18next } from "react-i18next"

void i18n.use(initReactI18next).init({
  resources: {
    en: {
      translation: {
        supplier: "Find supplier",
        insights: "Insights",
        help: "Help",
        login: "Login",
      },
    },
    hi: {
      translation: {
        supplier: "आपूर्तिकर्ता खोजें",
        insights: "जानकारी",
        help: "सहायता",
        login: "लॉग इन",
      },
    },
  },
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
})

export default i18n
