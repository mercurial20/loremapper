/** A setting's value in words: `labels` laid evenly over −1 … +1, the one `v` falls in. */
export const describe = (v: number, labels: string[]): string => labels[Math.min(labels.length - 1, Math.floor(((v + 1) / 2) * labels.length))];
