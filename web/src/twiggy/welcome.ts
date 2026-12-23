/**
 * The two dishes on the opening, which has to be there before the server has said anything. A test compares them with the
 * catalogue. The first is spicy, and a paneer dish wherever the city has one, so that its picture can load early.
 * Mumbai and Hyderabad have none. Mumbai, Hyderabad and Chennai have no sweets, so a mild dish stands second there.
 */
import type { CityId } from '../table/types.ts';
import type { Laid } from './api.ts';
import { dishFrom, type TableDish } from './convert.ts';

type Plate = Laid['dishes'][number];
// prettier-ignore
export const WELCOME: Record<CityId, [Plate, Plate]> = {
  blr: [
    { id: 'D1815', name: 'Kadai Paneer (Regular)', kitchen_id: 'R073', kitchen: 'Tadka Cafe 73', cuisine: 'North Indian', price: 272, minutes: 27, rating: 4.5, mark: 'veg', spice: 4, jain: false, allergens: ['dairy'] },
    { id: 'D0169', name: 'Gulab Jamun (Regular)', kitchen_id: 'R007', kitchen: 'Dosa Junction 7', cuisine: 'Desserts', price: 148, minutes: 24, rating: 4.8, mark: 'veg', spice: 1, jain: false, allergens: ['dairy','gluten'] },
  ],
  bom: [
    { id: 'D1680', name: 'Paneer Biryani', kitchen_id: 'R068', kitchen: 'Masala Cafe 68', cuisine: 'Biryani', price: 277, minutes: 35, rating: 4.4, mark: 'veg', spice: 4, jain: false, allergens: ['dairy','tree_nut'] },
    { id: 'D2434', name: 'Idli Sambar (Combo)', kitchen_id: 'R098', kitchen: 'Dosa Junction 98', cuisine: 'South Indian', price: 231, minutes: 37, rating: 4.6, mark: 'veg', spice: 0, jain: true, allergens: [] },
  ],
  del: [
    { id: 'D0812', name: 'Kadai Paneer (Regular)', kitchen_id: 'R033', kitchen: 'Tadka Express 33', cuisine: 'North Indian', price: 231, minutes: 31, rating: 3.8, mark: 'veg', spice: 4, jain: false, allergens: ['dairy'] },
    { id: 'D2159', name: 'Gulab Jamun (Regular)', kitchen_id: 'R087', kitchen: 'Dosa Co 87', cuisine: 'Desserts', price: 151, minutes: 35, rating: 4.9, mark: 'veg', spice: 0, jain: false, allergens: ['dairy','gluten'] },
  ],
  hyd: [
    { id: 'D2493', name: 'Paneer Biryani (Special)', kitchen_id: 'R100', kitchen: 'Masala Point 100', cuisine: 'Biryani', price: 286, minutes: 19, rating: 4.8, mark: 'veg', spice: 3, jain: false, allergens: ['dairy','tree_nut'] },
    { id: 'D0831', name: 'Idli Sambar', kitchen_id: 'R034', kitchen: 'Chaat Darbar 34', cuisine: 'South Indian', price: 184, minutes: 40, rating: 4.7, mark: 'veg', spice: 1, jain: true, allergens: [] },
  ],
  maa: [
    { id: 'D1935', name: 'Kadai Paneer (Regular)', kitchen_id: 'R078', kitchen: 'Tadka Junction 78', cuisine: 'North Indian', price: 277, minutes: 19, rating: 3.6, mark: 'veg', spice: 3, jain: false, allergens: ['dairy'] },
    { id: 'D1040', name: 'Idli Sambar (Regular)', kitchen_id: 'R042', kitchen: 'Biryani Co 42', cuisine: 'South Indian', price: 277, minutes: 36, rating: 4.4, mark: 'veg', spice: 1, jain: true, allergens: [] },
  ],
  pnq: [
    { id: 'D2213', name: 'Kadai Paneer (Regular)', kitchen_id: 'R089', kitchen: 'Spice Express 89', cuisine: 'North Indian', price: 272, minutes: 17, rating: 3.7, mark: 'veg', spice: 3, jain: false, allergens: ['dairy'] },
    { id: 'D0563', name: 'Gulab Jamun (Regular)', kitchen_id: 'R023', kitchen: 'Chaat Point 23', cuisine: 'Desserts', price: 151, minutes: 29, rating: 4.9, mark: 'veg', spice: 0, jain: false, allergens: ['dairy','gluten'] },
  ],
};
const ready = new Map<CityId, TableDish[]>();
export function welcome(city: CityId): TableDish[] {
  let dishes = ready.get(city);
  if (!dishes) ready.set(city, (dishes = WELCOME[city].map(dishFrom)));
  return dishes;
}
