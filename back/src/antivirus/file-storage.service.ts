import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Stockage privé des fichiers (lot 7g) : volume Docker persistant (`FILE_STORAGE_DIR`, défaut
 * `./storage` hors Docker), jamais servi directement. Zones fixes ; noms = identifiants générés
 * par le serveur (32 hex) : aucun nom ni chemin fourni par le client n'atteint le disque.
 * Écriture atomique (fichier temporaire puis renommage) : un arrêt brutal ne laisse jamais un
 * fichier partiel sous son nom final.
 */
/** Lot 8 : `media` / `media_quarantine` = galerie des événements, distincte des fichiers du chat
 * (jamais touchée par les balayages ni la purge du chat). Variante d'image : `<clé>-w<largeur>`. */
export type StorageArea =
  | 'quarantine'
  | 'files'
  | 'evidence'
  | 'media'
  | 'media_quarantine';
const AREAS: readonly StorageArea[] = [
  'quarantine',
  'files',
  'evidence',
  'media',
  'media_quarantine',
];
const KEY = /^[a-f0-9]{32}(-w(400|800|1600|2560))?$/;

export class StorageKeyError extends Error {}

@Injectable()
export class FileStorageService {
  private ready: Promise<void> | null = null;

  get root(): string {
    return resolve(
      process.env.FILE_STORAGE_DIR ?? join(process.cwd(), 'storage'),
    );
  }

  newKey(): string {
    return randomBytes(16).toString('hex');
  }

  /** Chemin d'un fichier ; refuse toute clé hors format (aucune traversée possible). */
  path(area: StorageArea, key: string): string {
    if (!AREAS.includes(area) || !KEY.test(key))
      throw new StorageKeyError('BAD_KEY');
    return join(this.root, area, key);
  }

  private ensure() {
    this.ready ??= Promise.all(
      [...AREAS, 'tmp'].map((a) =>
        fs.mkdir(join(this.root, a), { recursive: true, mode: 0o700 }),
      ),
    ).then(() => undefined);
    return this.ready;
  }

  async write(area: StorageArea, key: string, content: Buffer) {
    await this.ensure();
    const target = this.path(area, key);
    const tmp = join(
      this.root,
      'tmp',
      `${key}.${randomBytes(4).toString('hex')}.part`,
    );
    await fs.writeFile(tmp, content, { mode: 0o600, flag: 'wx' });
    await fs.rename(tmp, target);
  }

  async read(area: StorageArea, key: string): Promise<Buffer> {
    return fs.readFile(this.path(area, key));
  }

  stream(area: StorageArea, key: string) {
    return createReadStream(this.path(area, key));
  }

  async exists(area: StorageArea, key: string): Promise<boolean> {
    try {
      await fs.access(this.path(area, key));
      return true;
    } catch {
      return false;
    }
  }

  /** Déplacement entre zones (même volume : renommage atomique). */
  async move(from: StorageArea, to: StorageArea, key: string) {
    await this.ensure();
    await fs.rename(this.path(from, key), this.path(to, key));
  }

  async copy(from: StorageArea, to: StorageArea, key: string, newKey: string) {
    await this.ensure();
    await fs.copyFile(this.path(from, key), this.path(to, newKey));
  }

  /** Suppression idempotente (fichier déjà absent = succès). */
  async remove(area: StorageArea, key: string) {
    try {
      await fs.unlink(this.path(area, key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }

  async removeEverywhere(key: string) {
    await this.remove('quarantine', key);
    await this.remove('files', key);
  }

  /** Fichiers d'une zone plus anciens que `olderThanMs` (balayage des orphelins). */
  async list(
    area: StorageArea | 'tmp',
    olderThanMs: number,
  ): Promise<string[]> {
    await this.ensure();
    const dir = join(this.root, area);
    const names = await fs.readdir(dir);
    const limit = Date.now() - olderThanMs;
    const result: string[] = [];
    for (const name of names) {
      try {
        const stat = await fs.stat(join(dir, name));
        if (stat.isFile() && stat.mtimeMs < limit) result.push(name);
      } catch {
        // supprimé entre-temps
      }
    }
    return result;
  }

  async removeTmp(name: string) {
    if (!/^[a-f0-9]{32}\.[a-f0-9]{8}\.part$/.test(name)) return;
    try {
      await fs.unlink(join(this.root, 'tmp', name));
    } catch {
      // déjà absent
    }
  }
}
