import PageHeader from "../components/Header";

const ConditionsPage = () => {
  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-linear-to-b from-green-600/30 via-white/10 to-green-600/40">
      <PageHeader
        title="Conditions d'utilisation"
        subtitle="Dernière mise à jour : avril 2026"
        maxWidth="max-w-2xl"
        backButton={{ label: "Retour à l'inscription" }}
      />

      <main className="max-w-2xl mx-auto px-4 py-6 sm:px-6 lg:px-8 space-y-4">

        <section className="bg-white rounded-2xl border border-gray-100 p-5 sm:p-6 shadow-gray-900/30 shadow-md">
          <h2 className="text-base font-semibold text-gray-900 mb-2">
            1. Objet
          </h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            Bénévolink est une plateforme de mise en relation entre organisateurs
            d'événements et bénévoles. Les présentes conditions régissent
            l'utilisation du service par toute personne qui s'inscrit ou navigue
            sur la plateforme.
          </p>
        </section>

        <section className="bg-white rounded-2xl border border-gray-100 p-5 sm:p-6 shadow-gray-900/30 shadow-md">
          <h2 className="text-base font-semibold text-gray-900 mb-2">
            2. Inscription et compte
          </h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            Pour accéder aux fonctionnalités complètes, vous devez créer un
            compte en fournissant une adresse e-mail valide et un mot de passe
            sécurisé. Vous êtes responsable de la confidentialité de vos
            identifiants et de toute activité effectuée depuis votre compte.
          </p>
        </section>

        <section className="bg-white rounded-2xl border border-gray-100 p-5 sm:p-6 shadow-gray-900/30 shadow-md">
          <h2 className="text-base font-semibold text-gray-900 mb-2">
            3. Utilisation du service
          </h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            Vous vous engagez à utiliser Bénévolink de manière licite et
            respectueuse. Il est notamment interdit de publier des contenus
            inexacts, offensants ou contraires à la loi, de tenter d'accéder à
            des données ne vous appartenant pas, ou d'utiliser la plateforme à
            des fins commerciales non autorisées.
          </p>
        </section>

        <section className="bg-white rounded-2xl border border-gray-100 p-5 sm:p-6 shadow-gray-900/30 shadow-md">
          <h2 className="text-base font-semibold text-gray-900 mb-2">
            4. Données personnelles
          </h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            Les données collectées (nom, prénom, adresse, photo de profil…) sont
            utilisées exclusivement pour faire fonctionner le service et mettre
            en relation bénévoles et organisateurs. Elles ne sont jamais
            revendues à des tiers. Conformément au RGPD, vous disposez d'un
            droit d'accès, de rectification et de suppression de vos données.
          </p>
        </section>

        <section className="bg-white rounded-2xl border border-gray-100 p-5 sm:p-6 shadow-gray-900/30 shadow-md">
          <h2 className="text-base font-semibold text-gray-900 mb-2">
            5. Responsabilités
          </h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            Bénévolink agit en tant qu'intermédiaire technique et ne peut être
            tenu responsable des événements organisés ni des engagements pris
            entre organisateurs et bénévoles. Chaque utilisateur est responsable
            du contenu qu'il publie et des informations qu'il communique.
          </p>
        </section>

        <section className="bg-white rounded-2xl border border-gray-100 p-5 sm:p-6 shadow-gray-900/30 shadow-md">
          <h2 className="text-base font-semibold text-gray-900 mb-2">
            6. Modification des conditions
          </h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            Bénévolink se réserve le droit de modifier les présentes conditions
            à tout moment. Les utilisateurs seront informés des modifications
            importantes. La poursuite de l'utilisation du service après
            notification vaut acceptation des nouvelles conditions.
          </p>
        </section>

        <section className="bg-white rounded-2xl border border-gray-100 p-5 sm:p-6 shadow-gray-900/30 shadow-md ">
          <h2 className="text-base font-semibold text-gray-900 mb-2">
            7. Contact
          </h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            Pour toute question concernant ces conditions, vous pouvez nous
            contacter à l'adresse :{" "}
            <a
              href="mailto:contact@benevolink.fr"
              className="text-green-600 hover:underline font-medium"
            >
              contact@benevolink.fr
            </a>
          </p>
        </section>

        <div className="h-4" />
      </main>
    </div>
  );
};

export default ConditionsPage;
