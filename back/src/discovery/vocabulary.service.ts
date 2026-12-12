import { Injectable } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { skill_status } from 'prisma/generated/prisma/enums';
import { DISCOVERABLE } from './candidate-loader.service';
import { correctWord, normalizeText } from './discovery-rules';
import type { TokenVariants } from './discovery-engine';

const TTL_MS = 10 * 60_000;

/**
 * Tolérance aux petites fautes (6.3). Un index SQL ne corrige pas l'orthographe : le vocabulaire
 * réel (titres d'événements et de missions découvrables, associations actives, types, catégories,
 * compétences publiées) est construit en mémoire (rafraîchi toutes les 10 min, données
 * publiques), puis chaque mot inconnu de 4 lettres ou plus est rapproché du mot connu le plus
 * proche (Damerau-Levenshtein ≤ 1, ≤ 2 dès 8 lettres). La requête SQL cherche alors le mot saisi
 * OU sa correction.
 */
@Injectable()
export class VocabularyService {
  private cache: { at: number; words: Map<string, number> } | null = null;
  private loading: Promise<Map<string, number>> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  invalidate() {
    this.cache = null;
  }

  async words(): Promise<Map<string, number>> {
    if (this.cache && Date.now() - this.cache.at < TTL_MS)
      return this.cache.words;
    this.loading ??= this.build().finally(() => (this.loading = null));
    const words = await this.loading;
    this.cache = { at: Date.now(), words };
    return words;
  }

  private async build(): Promise<Map<string, number>> {
    const [events, orgs, domains, categories, skills] = await Promise.all([
      this.prisma.event.findMany({
        where: DISCOVERABLE,
        select: { name: true, task: { select: { name: true } } },
        take: 20_000,
      }),
      this.prisma.organization.findMany({
        where: { status: 'active' },
        select: { name: true },
        take: 20_000,
      }),
      this.prisma.domain.findMany({ select: { name: true } }),
      this.prisma.skill_category.findMany({
        select: { name: true, label: true },
      }),
      this.prisma.skill.findMany({
        where: { status: skill_status.approved },
        select: { name: true },
      }),
    ]);
    const words = new Map<string, number>();
    const add = (text: string | null | undefined) => {
      for (const w of normalizeText(text ?? '').split(' '))
        if (w.length >= 3) words.set(w, (words.get(w) ?? 0) + 1);
    };
    for (const e of events) {
      add(e.name);
      for (const t of e.task) add(t.name);
    }
    orgs.forEach((o) => add(o.name));
    domains.forEach((d) => add(d.name));
    categories.forEach((c) => add(`${c.name} ${c.label ?? ''}`));
    skills.forEach((s) => add(s.name));
    return words;
  }

  /** Mots de la requête avec leur correction éventuelle, et la liste des corrections appliquées. */
  async variants(tokens: string[]): Promise<{
    tokens: TokenVariants[];
    corrections: { from: string; to: string }[];
  }> {
    if (!tokens.length) return { tokens: [], corrections: [] };
    const vocabulary = await this.words();
    const corrections: { from: string; to: string }[] = [];
    const out = tokens.map((word) => {
      const fixed = correctWord(word, vocabulary);
      if (!fixed) return [{ word, weight: 1 }];
      corrections.push({ from: word, to: fixed });
      return [
        { word, weight: 1 },
        { word: fixed, weight: 0.8 },
      ];
    });
    return { tokens: out, corrections };
  }

  /** Termes connus commençant par le préfixe (suggestions). */
  async terms(prefix: string, limit: number): Promise<string[]> {
    const p = normalizeText(prefix);
    if (p.length < 2) return [];
    const last = p.split(' ').pop()!;
    const vocabulary = await this.words();
    return [...vocabulary.entries()]
      .filter(([w]) => w.startsWith(last) && w !== last)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([w]) => w);
  }
}
