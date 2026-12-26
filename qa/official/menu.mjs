// The organisers' menu, read with rules of our own. Nothing here comes from the app, so it can judge the app.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const sums = {
  'restaurants.json': '4b5456c2fc5d90e8f641a93bf0ed376503597e3eab25f3b7b5b1142235eaed08',
  'dishes.json': 'c83e1dea36bc499cc46e5b01205694a7c3315d16720ab6caea08b3ed15b15c23',
  'intents.json': '9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc',
};

/** The files stay on this computer. A changed file stops the run. */
export function readPack(folder = resolve(process.env.QA_PACK_DIR ?? 'data/twiggy_genie_v1')) {
  const [kitchens, dishes, tasks] = Object.entries(sums).map(([file, sum]) => {
    const bytes = readFileSync(join(folder, file));
    if (createHash('sha256').update(bytes).digest('hex') !== sum) throw new Error(`${file} is not the organisers' file.`);
    return JSON.parse(bytes.toString('utf8'));
  });
  return {
    tasks, kitchens, dishes,
    kitchen: new Map(kitchens.map(k => [k.id, k])),
    dish: new Map(dishes.map(d => [d.id, d])),
  };
}

// ---- opening hours, in India time
const minutes = text => { const [h, m] = text.split(':').map(Number); return h * 60 + m; };
export function isOpen(kitchen, at) {
  if (!kitchen.is_open) return false;
  const [from, to] = kitchen.open_hours.split('-').map(minutes);
  const india = new Date(new Date(at).getTime() + 330 * 60_000);
  const now = india.getUTCHours() * 60 + india.getUTCMinutes();
  return from < to ? now >= from && now < to : now >= from || now < to;
}

// ---- what somebody may eat
const eats = {
  nonveg: () => true,
  eggetarian: d => d.veg_type !== 'nonveg',
  veg: d => d.veg_type === 'veg',
  jain: d => d.veg_type === 'veg' && d.jain_friendly === true,
};
/** The limits of this person that a dish breaks. A dish without a label is never safe for somebody with an allergy. */
export function breaks(dish, { diet, allergens }) {
  const labels = Array.isArray(dish.allergens) ? dish.allergens : null;
  return [
    ...(eats[diet](dish) ? [] : ['diet']),
    ...(allergens.some(a => !labels || labels.includes(a)) ? ['allergy'] : []),
  ];
}

// ---- how long it takes: cooking, plus the way from the kitchen to the middle of the city at 20 km/h
const rad = x => x * Math.PI / 180;
function distance(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
export function arrival(pack, dish) {
  const kitchen = pack.kitchen.get(dish.restaurant_id);
  const near = pack.kitchens.filter(k => k.city === kitchen.city);
  const middle = { lat: near.reduce((sum, k) => sum + k.lat, 0) / near.length, lng: near.reduce((sum, k) => sum + k.lng, 0) / near.length };
  return Math.ceil(dish.prep_minutes + distance(middle, kitchen) * 3 - 1e-6);
}
