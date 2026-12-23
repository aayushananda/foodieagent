import type { CityId } from '../types.ts';

export interface City {
  id: CityId;
  name: string;
  /** Three letters for order codes. */
  short: string;
  own: string;
  /** "Hungry?" in the local language. Have a native speaker check these before launch. */
  greeting: string;
  lang: string;
  font: string;
  /** Some scripts are wider or taller, so each greeting has its own size factor. */
  scale: number;
  colour: string;
  /** What the picture shows. */
  sight: string;
}

export const CITIES: City[] = [
  {
    id: 'blr',
    name: 'Bengaluru',
    short: 'BLR',
    own: 'ಬೆಂಗಳೂರು',
    greeting: 'ಹಸಿವಾಗಿದೆಯಾ?',
    lang: 'kn',
    font: 'Anek Kannada',
    scale: 0.9,
    colour: '#ffc02e',
    sight: 'Vidhana Soudha',
  },
  {
    id: 'bom',
    name: 'Mumbai',
    short: 'BOM',
    own: 'मुंबई',
    greeting: 'भूक लागली?',
    lang: 'mr',
    font: 'Anek Devanagari',
    scale: 1.08,
    colour: '#fea547',
    sight: 'Gateway of India',
  },
  {
    id: 'del',
    name: 'Delhi',
    short: 'DEL',
    own: 'दिल्ली',
    greeting: 'भूख लगी है?',
    lang: 'hi',
    font: 'Anek Devanagari',
    scale: 1.04,
    colour: '#7cc7ff',
    sight: 'India Gate',
  },
  {
    id: 'hyd',
    name: 'Hyderabad',
    short: 'HYD',
    own: 'హైదరాబాద్',
    greeting: 'ఆకలేస్తుందా?',
    lang: 'te',
    font: 'Anek Telugu',
    scale: 0.92,
    colour: '#aee571',
    sight: 'Charminar',
  },
  {
    id: 'maa',
    name: 'Chennai',
    short: 'MAA',
    own: 'சென்னை',
    greeting: 'பசிக்குதா?',
    lang: 'ta',
    font: 'Anek Tamil',
    scale: 0.88,
    colour: '#a5bcfe',
    sight: 'Shore Temple, Mahabalipuram',
  },
  {
    id: 'pnq',
    name: 'Pune',
    short: 'PNQ',
    own: 'पुणे',
    greeting: 'भूक लागली?',
    lang: 'mr',
    font: 'Anek Devanagari',
    scale: 1.08,
    colour: '#6fe0cb',
    sight: 'Shaniwar Wada',
  },
];

export const cityOf = (id: CityId): City => CITIES.find((c) => c.id === id) ?? CITIES[0]!;
