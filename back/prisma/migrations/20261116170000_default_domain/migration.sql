-- Donnée de référence : domaine « Autre », attribué par défaut à une association créée ou
-- modifiée sans domaine (ClubService). Garanti sur toute installation, y compris neuve.
--
-- Idempotent : `name` est la clé primaire (collation insensible à la casse) ; si « Autre »
-- (ou « autre ») existe déjà, INSERT IGNORE n'insère rien. Aucun autre domaine n'est modifié.
INSERT IGNORE INTO `domain` (`name`) VALUES ('Autre');