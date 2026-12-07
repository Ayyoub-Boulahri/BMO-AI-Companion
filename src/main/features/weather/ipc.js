// weather:get place?   -> { place, country, temp, feels, desc, icon, ... } (no place = BMO_CITY)
// weather:defaultCity  -> BMO_CITY or ''
const weather = require('./weather');

function register({ ipcMain }) {
  ipcMain.handle('weather:get', (_e, place) => weather.get(place ? String(place).slice(0, 80) : ''));
  ipcMain.handle('weather:defaultCity', () => weather.defaultCity());
}

module.exports = { register };
