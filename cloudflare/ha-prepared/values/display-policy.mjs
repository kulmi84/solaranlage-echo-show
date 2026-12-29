// Display only. Never an account/link/registration authority.
export const UPDATE_MESSAGE = 'Bitte die Integration „Meine Solaranlage“ in Home Assistant über HACS aktualisieren.';
export const HISTORY_MESSAGE = 'Warte auf Historien-Anzeigetexte';
export function storeDisplayRequired(env) {
  return env.STORE_DISPLAY_TEXT_REQUIRED === 'true'
    && ['live','development'].includes(env.STAGE)
    && env.WIDGET_PACKAGE_ID === 'SolarAccountImageBuild1211';
}
