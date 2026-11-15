import type { FeedbackTask, FeedbackVolunteer, MessageTarget } from "../../../interfaces/Feedback";

interface TaskCardProps {
  task: FeedbackTask;
  recos: Record<string, boolean>;
  messages: Record<string, string>;
  makeKey: (userId: number, taskId: number) => string;
  onToggleReco: (volunteer: FeedbackVolunteer) => void;
  onToggleRecoTask: (recommander: boolean) => void;
  onOpenMessage: (target: MessageTarget) => void;
}

export default function TaskCard({
  task,
  recos,
  messages,
  makeKey,
  onToggleReco,
  onToggleRecoTask,
  onOpenMessage,
}: TaskCardProps) {
  const tousRecommandes =
    task.volunteers.length > 0 &&
    task.volunteers.every((volunteer) => recos[makeKey(volunteer.id!, task.id!)]);

  const tousOntUnMessage =
    task.volunteers.length > 0 &&
    task.volunteers.every((volunteer) => !!messages[makeKey(volunteer.id!, task.id!)]);

  return (
    <div className="bg-white rounded-2xl border border-gray-100 mb-3 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-gray-50">
        <div>
          <span className="text-sm font-medium text-gray-900">{task.name}</span>
          <span className="text-xs text-gray-400 ml-2">
            {task.volunteers.length} bénévole{task.volunteers.length > 1 ? "s" : ""}
          </span>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => onToggleRecoTask(!tousRecommandes)}
            className={`text-xs px-2 py-1.5 rounded-lg border font-medium transition
              ${tousRecommandes
                ? "bg-green-600 text-white border-green-600"
                : "bg-white text-gray-600 border-gray-200 hover:border-green-400"
              }`}
          >
            {tousRecommandes ? "★" : "☆"} Tous
          </button>

          <button
            onClick={tousOntUnMessage ? undefined : () => onOpenMessage({ kind: "task", task })}
            disabled={tousOntUnMessage}
            className={`text-xs px-2 py-1.5 rounded-lg border font-medium transition
              ${tousOntUnMessage
                ? "border-blue-200 bg-blue-50 text-blue-400 cursor-not-allowed"
                : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"
              }`}
          >
            ✉ Message
          </button>
        </div>
      </div>

      {task.volunteers.map((volunteer) => {
        const key = makeKey(volunteer.id!, task.id!);
        const estRecommande = !!recos[key];
        const aUnMessage = !!messages[key];

        return (
          <div
            key={volunteer.id}
            className="flex items-center gap-3 px-4 py-3 border-b border-gray-50 last:border-b-0"
          >
            <img
              src={volunteer.profil_picture ?? undefined}
              className="w-9 h-9 rounded-full object-cover"
              alt={volunteer.first_name}
            />

            <div className="flex-1 min-w-0">
              <span className="text-sm font-medium text-gray-900 block truncate">
                {volunteer.first_name} {volunteer.last_name}
              </span>
              <div className="flex gap-2">
                {estRecommande && (
                  <span className="text-xs text-green-700">★ Recommandé·e</span>
                )}
                {aUnMessage && (
                  <span className="text-xs text-blue-600">✉ Message enregistré</span>
                )}
              </div>
            </div>

            <div className="flex gap-1.5">
              <button
                onClick={() => onToggleReco(volunteer)}
                className={`text-xs px-2 py-1.5 rounded-lg border font-medium transition
                  ${estRecommande
                    ? "bg-green-600 text-white border-green-600"
                    : "bg-white text-gray-500 border-gray-200 hover:border-green-400"
                  }`}
              >
                {estRecommande ? "★" : "☆"}
                <span className="hidden sm:inline ml-1">
                  {estRecommande ? "Recommandé·e" : "Recommander"}
                </span>
              </button>

              <button
                onClick={aUnMessage ? undefined : () => onOpenMessage({ kind: "single", volunteer })}
                disabled={aUnMessage}
                className={`text-xs px-2 py-1.5 rounded-lg border font-medium transition
                  ${aUnMessage
                    ? "border-blue-200 bg-blue-50 text-blue-400 cursor-not-allowed"
                    : "bg-white text-gray-500 border-gray-200 hover:border-gray-400"
                  }`}
              >
                ✉<span className="hidden sm:inline ml-1">Message</span>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
