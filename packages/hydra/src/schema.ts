import { fail, number } from "banditypes";

export const wholeNumber = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) =>
  number().map((value) => (Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : fail()));

export const positiveInteger = wholeNumber(1);
