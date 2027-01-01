/**
 * The everyday name of a star's kind, from the catalogue's spectral type: its class letter
 * and its luminosity class. Presentation only; an unfamiliar type gets no name at all.
 */
export function starKindKey(spectralType: string | null): string | null {
  if (!spectralType) return null;
  const type = spectralType.trim();
  if (/^D/.test(type)) return "star_kind.white_dwarf";
  const letter = /^[OBAFGKM]/.exec(type)?.[0];
  if (!letter) return null;
  if (/I{3}/.test(type)) return "star_kind.giant";
  if (/IV/.test(type)) return "star_kind.subgiant";
  if (!/V/.test(type)) return null;
  return `star_kind.${letter.toLowerCase()}_dwarf`;
}
