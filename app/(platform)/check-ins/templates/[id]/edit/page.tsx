import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/current-user";
import * as checkinService from "@/lib/services/checkin.service";
import { TemplateBuilder, type TemplateInitial } from "@/components/check-ins/template-builder";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function EditCheckInTemplatePage({ params }: Props) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (user.role !== "TRAINER") redirect("/check-ins");

  const template = await checkinService.getTemplateById(id);
  if (!template || template.trainerId !== user.id) notFound();

  const initial: TemplateInitial = {
    id: template.id,
    name: template.name,
    description: template.description,
    frequency: template.frequency as TemplateInitial["frequency"],
    questions: template.questions.map((q) => ({
      id: q.id,
      questionText: q.questionText,
      questionType: q.questionType as TemplateInitial["questions"][number]["questionType"],
      options: q.options,
      isRequired: q.isRequired,
    })),
  };

  return <TemplateBuilder initial={initial} />;
}
