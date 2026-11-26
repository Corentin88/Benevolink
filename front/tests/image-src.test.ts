// Adresses et contrôles d'images (logo, couverture, avatar). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  apiImageUrl,
  avatarUrl,
  checkImageFile,
  initials,
  pickVariant,
  srcSet,
  uploadErrorMessage,
} from "../src/utils/image-src.ts";

describe("adresses d'images de l'API", () => {
  it("apiImageUrl préfixe la base sans double barre", () => {
    assert.equal(apiImageUrl("/api", "/images/abc", 400), "/api/images/abc/w/400");
    assert.equal(apiImageUrl("http://x.test/api/", "/images/abc", 800), "http://x.test/api/images/abc/w/800");
  });
  it("srcSet liste chaque variante", () => {
    assert.equal(srcSet("/api", "/images/k", [400, 800]), "/api/images/k/w/400 400w, /api/images/k/w/800 800w");
    assert.equal(srcSet("/api", "/images/k", []), "");
  });
  it("pickVariant choisit la plus grande variante qui tient, sinon la plus petite", () => {
    assert.equal(pickVariant([400, 800, 1600], 1000), 800);
    assert.equal(pickVariant([800, 1600], 300), 800);
    assert.equal(pickVariant([], 300, 400), 400);
  });
});

describe("avatarUrl", () => {
  it("chemin de l'API préfixé", () => {
    assert.equal(avatarUrl("/api", "/images/abc123/w/400"), "/api/images/abc123/w/400");
  });
  it("URL externe conservée, vecteezy et vide = avatar par défaut", () => {
    assert.equal(avatarUrl("/api", "https://exemple.org/p.jpg"), "https://exemple.org/p.jpg");
    assert.equal(avatarUrl("/api", "https://static.vecteezy.com/ti/x.jpg"), null);
    assert.equal(avatarUrl("/api", ""), null);
    assert.equal(avatarUrl("/api", null), null);
    assert.equal(avatarUrl("/api", undefined), null);
  });
  it("autres schémas et chemins douteux refusés", () => {
    assert.equal(avatarUrl("/api", "javascript:alert(1)"), null);
    assert.equal(avatarUrl("/api", "data:image/png;base64,AAAA"), null);
    assert.equal(avatarUrl("/api", "//evil.test/x.png"), null);
    assert.equal(avatarUrl("/api", "/images/../secret"), null);
    assert.equal(avatarUrl("/api", "/autre/chemin"), null);
  });
});

describe("contrôle local avant envoi", () => {
  it("accepte JPEG/PNG/WebP dans la limite", () => {
    assert.deepEqual(checkImageFile({ type: "image/png", size: 1000 }, 5000), { ok: true });
  });
  it("refuse format, taille et fichier vide avec un message", () => {
    const type = checkImageFile({ type: "image/gif", size: 10 }, 5000);
    assert.ok(!type.ok && type.code === "TYPE");
    const size = checkImageFile({ type: "image/webp", size: 6 * 1024 * 1024 }, 5 * 1024 * 1024);
    assert.ok(!size.ok && size.code === "SIZE" && size.message.includes("5 Mo"));
    const empty = checkImageFile({ type: "image/jpeg", size: 0 }, 5000);
    assert.ok(!empty.ok && empty.code === "EMPTY");
  });
  it("message par code d'erreur", () => {
    assert.match(uploadErrorMessage("IMAGE_INVALID", "x"), /illisible/);
    assert.equal(uploadErrorMessage("INCONNU", "repli"), "repli");
    assert.equal(uploadErrorMessage(undefined, "repli"), "repli");
  });
  it("initiales", () => {
    assert.equal(initials("Anne", "dupont"), "AD");
    assert.equal(initials(null, null), "?");
  });
});
