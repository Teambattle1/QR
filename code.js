// Reglerne for de koder, der er printet. Ligger for sig selv uden skærm, så de kan testes (tests/).

export const HOME = 'https://qr.eventday.dk/';
export const isLink = (s) => /^https?:\/\/\S+$/i.test(s || '');
/** «www.dr.dk» er også et link. Samme regel står i guest.html. */
export const asLink = (s) => (/^[\wæøå-]+(\.[\wæøå-]+)*\.[a-zæøå]{2,}([/?#]\S*)?$/i.test(s) ? `https://${s}` : s);

/** Formularen som en række i databasen. `old` er koden, der rettes: er den med tæller, hænger den ude,
 *  og så ændres type og adresse aldrig. */
export function toRow(f, old, id) {
  const to = asLink(f.where.trim());
  const printed = old?.type === 'activity';
  const type = printed ? 'activity' : f.type;
  let name = f.name.trim();
  if (!name) { try { name = new URL(to).hostname.replace(/^www\./, ''); } catch { name = to.slice(0, 30); } }
  return { id, type, name, section: f.section.trim(), description: f.description.trim(), target: type === 'activity' ? to : '',
    data: type !== 'activity' || !to ? to : printed ? old.data : `${HOME}?a=${id}`, size: +f.size || old?.size || 300, ecl: f.ecl, fg: f.fg, bg: f.bg };
}

/** Kun de felter, der er ændret, så en kollegas rettelser i de andre felter bliver stående. */
export const changes = (row, old) => Object.fromEntries(Object.entries(row).filter(([k, v]) => v !== (old[k] ?? '')));
