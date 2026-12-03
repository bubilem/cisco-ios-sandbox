// Uložení rozpracovaného zařízení v prohlížeči.
import { normalize } from './core/device.js';
const VERSION = 1;
const key = (type) => `ios-sandbox:v${VERSION}:${type}`;

export function load(type) {
  try {
    return normalize(JSON.parse(localStorage.getItem(key(type))));
  } catch {
    return null;
  }
}

export function save(device) {
  try {
    localStorage.setItem(key(device.type), JSON.stringify(device));
  } catch {
    // Úložiště může být zakázané; aplikace funguje i bez něj.
  }
}

// Postup v kampaních.
const read = (name, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(name)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (name, value) => {
  try {
    localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Bez úložiště se postup jen nezapamatuje.
  }
};
const DONE = `ios-sandbox:v${VERSION}:completed`;
export const completed = () => read(DONE, []);
export const complete = (id) => {
  if (!completed().includes(id)) write(DONE, [...completed(), id]);
};
export const loadMission = (id) => read(`ios-sandbox:v${VERSION}:mission:${id}`, null);
export const saveMission = (id, progress) => write(`ios-sandbox:v${VERSION}:mission:${id}`, progress);

// Co bylo otevřené naposledy: { mission } nebo { device }.
const LAST = `ios-sandbox:v${VERSION}:last`;
export const loadLast = () => read(LAST, null);
export const saveLast = (last) => write(LAST, last);

export function clear(type) {
  try {
    localStorage.removeItem(key(type));
  } catch {
    // viz výše
  }
}
