import type { Task } from './Task';
import type { Profil } from './Profil';
import type { User } from './User';

// Le feedback envoyé par le bénévole
export interface Feedback {
  description?: string;
  recommendation: boolean;
  user_id: number;
  task_id: number;
}

// Ce que le backend retourne après création
export interface FeedbackOrganization {
  id: number;
  description?: string;
  recommendation: boolean;
  user_id: number;
  task_id: number;
}

// Un bénévole dans la page feedback (on prend juste ce dont on a besoin)
export interface FeedbackVolunteer
  extends Pick<User, 'id'>,
          Pick<Profil, 'first_name' | 'last_name' | 'profil_picture'> {
  hasFeedback: boolean;
}

// Une tâche avec ses bénévoles (on prend juste id et name de Task)
export interface FeedbackTask extends Pick<Task, 'id' | 'name'> {
  volunteers: FeedbackVolunteer[];
}

// Ce que le backend retourne pour la page feedback complète
export interface FeedbackApiResponse {
  event: {
    id: number;
    name: string;
    end: string;
  };
  tasks: FeedbackTask[];
}
// ce que retourne le backend pour la page notification
export interface FeedbackNotification {
  eventId: number;
  eventName: string;
  eventImage: string;
  organizationName: string;
  eventEnd: string;
  totalAssigned: number;
  feedbackDone: number;
  feedbackMissing: number;
}
// La cible d'un message (un bénévole, une tâche, ou tous)
export type MessageTarget =
  | { kind: "single"; volunteer: FeedbackVolunteer }
  | { kind: "task";   task: FeedbackTask }
  | { kind: "all" };
