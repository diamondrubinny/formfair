export default (value) => /^[A-Za-z]+$/.test(value);
export const asyncOk = async (value) => value.length > 0;
export const zodLike = { safeParse: (value) => ({ success: value.length <= 10 }) };
export const pattern = /^[\p{L}\p{M}' .-]+$/gu;
export const validShape = (value) => ({ valid: value !== "O'Brien" });
export const thrower = (value) => {
  if (value.includes("'")) throw new Error('apostrophes are not allowed');
  return true;
};
export const returnsString = (value) => (value.length > 3 ? undefined : 'too short');
export const spins = () => {
  for (;;);
};
