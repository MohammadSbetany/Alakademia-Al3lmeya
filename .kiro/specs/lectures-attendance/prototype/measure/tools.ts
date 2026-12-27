export const ms = async <T>(f: () => Promise<T>): Promise<[number, T]> => { const t = performance.now(); const r = await f(); return [Math.round((performance.now() - t) * 10) / 10, r] }
export const median = async (n: number, f: () => Promise<unknown>) => { const all: number[] = []; for (let i = 0; i < n; i++) all.push((await ms(f))[0]); return all.sort((a, b) => a - b)[Math.floor(n / 2)] }
