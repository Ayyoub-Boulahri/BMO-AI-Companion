// PC actions (runs in MAIN): open apps / folders / websites / files, web search in the browser, notes,
// screenshots, volume, lock screen, files and folders, close an app (after the friend says yes),
// system status, clipboard. Only these fixed actions exist: BMO never runs a command the model wrote.
// Apps come from the installed .desktop entries, URLs are http(s) only, files stay in the home folder.
const { BMO_DIR, inHome, findFolder } = require('./common');
const { findApp } = require('./apps');
const { open, search, findSite } = require('./open');
const { createFile, createFolder, copyFile, find, readText, writeFile, openFile, files, resolveDir, CREATE_IN } = require('./files');
const { note, readNotes } = require('./notes');
const { closeApp } = require('./windows');
const { screenshot } = require('./screenshot');
const { volume, lock, status } = require('./system');
const { clipboardRead, clipboardWrite } = require('./clipboard');

module.exports = {
  open, search, note, screenshot, volume, lock, files, readNotes, closeApp, status, clipboardRead, clipboardWrite,
  createFile, createFolder, copyFile, find, readText, writeFile, openFile, inHome, resolveDir, findApp, findFolder, findSite, BMO_DIR, CREATE_IN,
};
