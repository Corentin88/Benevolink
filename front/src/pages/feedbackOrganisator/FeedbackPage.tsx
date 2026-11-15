import { useState } from "react";
import type {
  Feedback,
  FeedbackTask,
  FeedbackVolunteer,
  MessageTarget,
} from "../../interfaces/Feedback";
import TaskCard from "./components/TaskCard";
import MessageModal from "./components/MessageModal";
import ConfirmModal from "./components/ConfirmModal";
import {
  useFeedbackOrganizator,
  useCreateFeedbacks,
} from "../../services/hooks/use-feedback_organizator.service";
import { useNavigate, useParams } from "react-router";
import ErrorPage from "../../components/error/erreur403";
import PageHeader from "../../components/Header";

export default function FeedbackPage() {
  // Récupère l'ID de l'événement depuis les paramètres de l'URL
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();

  // Récupère les données de feedback pour l'événement
  const { data, isLoading, isError } = useFeedbackOrganizator(Number(eventId));
  const { mutate: createFeedbacks } = useCreateFeedbacks();

  // États pour gérer les recommandations et les messages
  const [recos, setRecos] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  // Qui recevra le message (bénévole ou tâche ou tout le monde)
  const [messageTarget, setMessageTarget] = useState<MessageTarget | null>(
    null,
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  if (isLoading)
    return <div className="p-8 text-center text-gray-400">Chargement...</div>;

  if (isError || !data) {
    return (
      <ErrorPage
        title="Accès refusé"
        message="Cet événement n'existe pas ou ne vous appartient pas."
        icon="🔒"
        fallbackTo="/notifications"
        fallbackLabel="Retour aux notifications"
      />
    );
  }
  // Fonction pour créer une clé unique entre un bénévole et une tâche
  const makeKey = (userId: number, taskId: number) => `${userId}-${taskId}`;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };
  // Fonction pour récupérer toutes les clés uniques
  const getAllKeys = (taskList: FeedbackTask[]) =>
    taskList.flatMap((task) =>
      task.volunteers.map((volunteer) => ({
        key: makeKey(volunteer.id!, task.id!),
        userId: volunteer.id!,
        taskId: task.id!,
      })),
    );
  // ajoute ou retire un bénévole d'une tâche
  const toggleReco = (volunteer: FeedbackVolunteer, taskId: number) => {
    const key = makeKey(volunteer.id!, taskId); // on crée la clé
    setRecos((prev) => {
      const copy = { ...prev }; // prev est un objet qui contient les clés, on le copie
      if (copy[key]) {
        // si la clé existe
        delete copy[key]; // on la supprime
        showToast(`${volunteer.first_name} retiré·e de la tâche`);
      } else {
        copy[key] = true; // on l'ajoute
        showToast(`★ ${volunteer.first_name} recommandé·e pour cette tâche`);
      }
      return copy;
    });
  };
  // ajoute ou retire plusieurs bénévoles d'une tâche (tous)
  const setRecoKeys = (keys: string[], recommander: boolean) => {
    setRecos((prev) => {
      const copy = { ...prev };
      keys.forEach((key) => {
        if (recommander) copy[key] = true;
        else delete copy[key];
      });
      return copy;
    });
  };

  const handleMessageConfirm = (texte: string, withReco: boolean) => {
    if (!messageTarget) return;
    // on récupère toutes les entrées correspondant à la cible du message
    let entries: { key: string; userId: number; taskId: number }[] = [];

    if (messageTarget.kind === "single") {
      // on filtre les entrées pour ne garder que celles qui correspondent au bénévole
      entries = getAllKeys(data.tasks).filter(
        (uniqueUser) => uniqueUser.userId === messageTarget.volunteer.id,
      );
    } else if (messageTarget.kind === "task") {
      // on récupère toutes les entrées de la tâche
      entries = getAllKeys([messageTarget.task]);
    } else {
      entries = getAllKeys(data.tasks);
    }
    // on met à jour les messages
    setMessages((prev) => {
      const copy = { ...prev };
      entries.forEach(({ key }) => {
        copy[key] = texte;
      });
      return copy;
    });
    // on met à jour les recommandations
    if (withReco) {
      setRecoKeys(
        entries.map((entry) => entry.key),
        true,
      );
    }

    setMessageTarget(null);
    showToast(
      withReco
        ? "★ Recommandés + message enregistré ✓"
        : "✉ Message enregistré ✓",
    );
  };
  // construit le payload et envoie les feedbacks
  const handleConfirmAll = () => {
    const payload: Feedback[] = data.tasks.flatMap((task) =>
      task.volunteers.map((volunteer) => {
        const key = makeKey(volunteer.id!, task.id!);
        return {
          recommendation: recos[key] ?? false,
          description: messages[key] ?? undefined,
          user_id: volunteer.id!,
          task_id: task.id!,
        };
      }),
    );

    createFeedbacks(
      { eventId: Number(eventId), payload },
      {
        onSuccess: () => {
          setConfirmOpen(false);
          showToast("Feedbacks envoyés ✓");
          setTimeout(() => navigate("/notifications"), 1500);
        },
        onError: () => {
          showToast("Erreur lors de l'envoi des feedbacks ✗");
        },
      },
    );
  };

  const allKeys = getAllKeys(data.tasks); // toutes les entrées uniques (volontaire + tâche)
  const totalFeedbacks = allKeys.length; // nombre total de feedbacks
  const totalRecos = Object.keys(recos).length; // nombre de recommandations
  const allRecommanded = totalFeedbacks > 0 && totalRecos === totalFeedbacks; // tous recommandés
  const allHaveMessage =
    totalFeedbacks > 0 && allKeys.every(({ key }) => !!messages[key]); // tous ont un message

  const uniqueVolunteerIds = new Set(
    allKeys.map((uniqueKey) => uniqueKey.userId), // Set prend uniquement les valeurs uniques
  );
  const totalUniqueVolunteers = uniqueVolunteerIds.size;
  // acc : accumulateur, task : tâche actuelle, reduce : méthode qui parcourt chaque élément du tableau
  const totalTasks = data.tasks.reduce(
    //
    (acc, task) => acc + task.volunteers.length,
    0,
  );

  return (
    <div className="min-h-screen bg-gray-50">
      {/* <header className="bg-white border-b px-4 py-5 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto">
          <BackButton
            fallbackTo="/notifications"
            label="Retour aux notifications"
          />

          <div className="flex flex-wrap items-end justify-between gap-2 mb-3">
            <h1 className="text-lg font-semibold text-gray-900">
              {data.event.name}
            </h1>

            <div className="text-right">
              <p className="text-xs text-gray-400">
                {totalRecos} / {totalFeedbacks} recommandé
                {totalFeedbacks > 1 ? "s" : ""}
              </p>
              {totalTasks > totalUniqueVolunteers && (
                <p className="text-xs text-amber-500 mt-0.5">
                  ⚠ {totalUniqueVolunteers} bénévoles uniques sur{" "}
                  {totalFeedbacks} entrées
                </p>
              )}
            </div>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => {
                setRecoKeys(
                  allKeys.map((e) => e.key),
                  !allRecommanded,
                );
                showToast(
                  allRecommanded ? "Tous retirés" : "★ Tous recommandés",
                );
              }}
              className={`text-xs px-3 py-1.5 rounded-lg border font-medium transition
                ${
                  allRecommanded
                    ? "bg-green-600 text-white border-green-600"
                    : "bg-white text-gray-600 border-gray-200 hover:border-green-400"
                }`}
            >
              {allRecommanded ? "★ Tous recommandés" : "☆ Recommander tous"}
            </button>

            <button
              onClick={
                allHaveMessage
                  ? undefined
                  : () => setMessageTarget({ kind: "all" })
              }
              disabled={allHaveMessage}
              className={`text-xs px-3 py-1.5 rounded-lg border font-medium transition
                ${
                  allHaveMessage
                    ? "border-blue-200 bg-blue-50 text-blue-400 cursor-not-allowed"
                    : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"
                }`}
            >
              ✉ Message à tous
            </button>
          </div>
        </div>
      </header> */}
      <PageHeader
        title={data.event.name}
        subtitle={`${totalRecos} / ${totalFeedbacks} recommandé${totalFeedbacks > 1 ? "s" : ""}`}
        maxWidth="max-w-7xl"
        backButton={{
          fallbackTo: "/notifications",
          label: "Retour aux notifications",
        }}
      >
        {/* Avertissement bénévoles multiples */}
        {totalTasks > totalUniqueVolunteers && (
          <p className="text-xs text-amber-500">
            ⚠ {totalUniqueVolunteers} bénévoles uniques sur {totalFeedbacks}{" "}
            entrées
          </p>
        )}

        {/* Boutons d'action globaux */}
        <div className="flex gap-2 mt-2">
          <button
            onClick={() => {
              setRecoKeys(
                allKeys.map((e) => e.key),
                !allRecommanded,
              );
              showToast(allRecommanded ? "Tous retirés" : "★ Tous recommandés");
            }}
            className={`text-xs px-3 py-1.5 rounded-lg border font-medium transition
              ${
                allRecommanded
                  ? "bg-green-600 text-white border-green-600"
                  : "bg-white text-gray-600 border-gray-200 hover:border-green-400"
              }`}
          >
            {allRecommanded ? "★ Tous recommandés" : "☆ Recommander tous"}
          </button>

          <button
            onClick={
              allHaveMessage
                ? undefined
                : () => setMessageTarget({ kind: "all" })
            }
            disabled={allHaveMessage}
            className={`text-xs px-3 py-1.5 rounded-lg border font-medium transition
              ${
                allHaveMessage
                  ? "border-blue-200 bg-blue-50 text-blue-400 cursor-not-allowed"
                  : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"
              }`}
          >
            ✉ Message à tous
          </button>
        </div>
      </PageHeader>
      <main className="max-w-2xl mx-auto px-4 py-4">
        {totalTasks > totalUniqueVolunteers && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 text-xs text-amber-700">
            💡 Certains bénévoles apparaissent dans plusieurs tâches. Chaque
            ligne représente une tâche différente — vous pouvez donner des
            appréciations différentes pour chaque tâche du même bénévole.
          </div>
        )}

        {data.tasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            recos={recos}
            messages={messages}
            makeKey={makeKey}
            onToggleReco={(volunteer) => toggleReco(volunteer, task.id!)}
            onToggleRecoTask={(recommander) => {
              const keys = task.volunteers.map((volunteer) =>
                makeKey(volunteer.id!, task.id!),
              );
              setRecoKeys(keys, recommander);
              showToast(
                `${keys.length} bénévole${keys.length > 1 ? "s" : ""} ${recommander ? "recommandés" : "retirés"}`,
              );
            }}
            onOpenMessage={setMessageTarget}
          />
        ))}

        <button
          onClick={() => setConfirmOpen(true)}
          className="w-full mt-4 py-3 rounded-xl font-medium bg-green-600 text-white hover:bg-green-700"
        >
          Valider les feedbacks ({totalRecos} / {totalFeedbacks})
        </button>
      </main>

      {messageTarget && (
        <MessageModal
          target={messageTarget}
          onClose={() => setMessageTarget(null)}
          onConfirm={handleMessageConfirm}
        />
      )}

      {confirmOpen && (
        <ConfirmModal
          totalVolunteers={totalFeedbacks}
          totalRecos={totalRecos}
          onClose={() => setConfirmOpen(false)}
          onConfirm={handleConfirmAll}
        />
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-gray-900 text-white text-sm px-4 py-2.5 rounded-xl shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
