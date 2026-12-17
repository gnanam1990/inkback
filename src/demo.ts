/**
 * The demo program: today's standup form. All names and numbers are made up.
 * It is written top-down, the way a model streams OpenUI Lang, so the receipt prints card by card.
 */
export const STANDUP_PROGRAM = [
  `root = Stack([title, team, yesterday, today, checkin])`,
  `title = Text("Daily standup", "heading")`,
  `team = Tag("Team Inkwell - Thu 18 Dec", "gray")`,
  `yesterday = Card("Yesterday", [done])`,
  `done = Table([Col("Task", ["Parser streaming", "Receipt layout", "QR footer"]), Col("Owner", ["Asha", "Ravi", "Mei"]), Col("Hours", [3, 2.5, 1])])`,
  `today = Card("Today", [plan, load])`,
  `plan = Text("Read the form back from a phone photo, then tidy the 58 mm layout.")`,
  `load = BarChart("Open tickets", ["Asha", "Ravi", "Mei"], [4, 2, 5])`,
  `checkin = Card("Check in", [Form("checkin", [mood, hours, blockers, approve])])`,
  `mood = Select("mood", [SelectItem("good", "On track"), SelectItem("slow", "Slow"), SelectItem("blocked", "Blocked")])`,
  `hours = Digits("hours", "Hours planned today", 2)`,
  `blockers = Input("blockers", "Blockers (write here)")`,
  `approve = Button("Approve today's plan", Action([@ToAssistant("approve")]), "primary")`,
].join("\n");
