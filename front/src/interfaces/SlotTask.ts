export type SlotPeriod = "morning" | "afternoon" | "evening"

export interface SlotTask {
  date: string
  slots: Record<SlotPeriod, boolean>
}
