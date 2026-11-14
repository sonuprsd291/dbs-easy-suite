import { Suspense } from "react";
import { Shell } from "@/components/projects/shared";
import { MyTasks } from "@/components/projects/my-tasks";

export default function MyTasksPage() {
  return <Suspense><Shell><MyTasks /></Shell></Suspense>;
}
