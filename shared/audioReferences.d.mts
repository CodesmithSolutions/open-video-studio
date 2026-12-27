export type AudioLimits = { count: number; min: number; total: number; imageRequired?: boolean };
export type AudioReference = { url: string; purpose: string; character: string; imageId?: string; seconds?: number };
type Image = { id: string; role: string };
export const purposes: string[];
export function validAudioUrl(url: string): boolean;
export function audioLimits(model: string): AudioLimits | undefined;
export function audioError(clips: AudioReference[], images: Image[], limits?: AudioLimits): string;
export function referencePrompt(model: string, prompt: string, images: Image[], clips: AudioReference[]): string;
