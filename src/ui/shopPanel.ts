import type { Offer, Shop } from '../sim/shop.ts';
import { element } from './screens.ts';

const money = (n: number) => `$${n.toLocaleString('en')}`;
const word = ({ state, item, level, price }: Offer) => (state !== 'full' ? money(price) : item.steps && level >= item.steps ? 'Max level' : item.id === 'medkit' ? 'Healthy' : item.id === 'ammo' || item.id === 'grenade' ? 'Full' : 'Owned');

/** What the kiosk sells. Bought with the number keys, so the hands stay on the game. */
export class ShopPanel {
  readonly node = element('section', 'shop');
  private readonly cash = element('b', '');
  private readonly rows: { row: HTMLElement; price: HTMLElement; level: HTMLElement }[] = [];
  private seen = '';

  constructor(name: string, shop: Shop) {
    this.node.hidden = true;
    const head = element('header', '');
    head.append(element('h2', '', name), this.cash);
    const list = element('ol', '');
    shop.offers().forEach(({ item }, i) => {
      const row = element('li', '');
      const price = element('em', '');
      const level = element('i', '');
      const text = element('div', '');
      text.append(element('strong', '', item.name), level, element('span', '', item.line));
      row.append(element('kbd', '', String((i + 1) % 10)), text, price);
      list.append(row);
      this.rows.push({ row, price, level });
    });
    this.node.append(head, list, element('footer', '', 'Press a number to buy · B to close'));
  }

  update(shop: Shop, open: boolean): void {
    this.node.hidden = !open;
    if (!open) return;
    const offers = shop.offers();
    const now = `${shop.cash}|${offers.map((o) => `${o.state}${o.price}`).join()}`;
    if (now === this.seen) return;
    this.seen = now;
    this.cash.textContent = money(shop.cash);
    offers.forEach((offer, i) => {
      const { row, price, level } = this.rows[i]!;
      row.className = offer.state;
      price.textContent = word(offer);
      level.textContent = offer.item.steps && offer.level ? `Level ${offer.level}` : '';
    });
  }

  /** Lights up the row of something that was just bought. */
  bought(index: number): void {
    this.rows[index]?.row.animate([{ background: '#4f9a52' }, {}], { duration: 500 });
  }
}
