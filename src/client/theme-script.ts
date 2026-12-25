export const THEME_KEY = 'kodialabs.tema';

/** Se ejecuta antes de pintar para que no parpadee el tema equivocado. */
export const THEME_SCRIPT = `try{if(localStorage.getItem('${THEME_KEY}')==='claro')document.documentElement.dataset.theme='light'}catch(e){}`;
