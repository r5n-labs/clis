import { join } from "node:path";

const HYDRA_SOURCE = "packages/hydra/src";
const [checkout = "", asked = "", ...given] = process.argv.slice(2);

export type Query = () => Promise<string> | string;

export const query = asked;
export const inputs = given;
export const load = (path: string) => import(join(checkout, path));
export const loadSource = (path: string) => load(join(HYDRA_SOURCE, path));
export const input = (index: number) => JSON.parse(inputs[index] ?? "null");
