import { readFileSync } from 'node:fs';
import { readGraph } from '../src/read.ts';

export const json = (name: string) => JSON.parse(readFileSync(new URL(`../../navigation-webview/test/fixtures/${name}.json`, import.meta.url), 'utf8'));
export const graph = (name: string) => readGraph(json(name));

export const PLACE = 'Buyer.Cart/Orders.OrderService.placeOrder';
export const CANCEL = 'Buyer.MyOrders/Orders.OrderService.cancelOrder';
export const ORDER = 'Buyer.#Orders.OrderService.getOrder';
