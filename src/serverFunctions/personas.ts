import { createServerFn } from "@tanstack/react-start";
import { PersonaService } from "@/server/features/personas/PersonaService";
import { requireProjectContext } from "@/serverFunctions/middleware";
import {
  deletePersonaSchema,
  personaPromptsSchema,
  projectPersonasSchema,
  savePersonaSchema,
  setPromptMetaSchema,
  suggestPersonasSchema,
} from "@/types/schemas/personas";

// Fork (personas).
export const getPromptMeta = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectPersonasSchema)
  .handler(({ context }) => PersonaService.getPromptMeta(context.projectId));

export const getPersonaCoverage = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectPersonasSchema)
  .handler(({ context }) => PersonaService.getCoverage(context.projectId));

export const savePersona = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(savePersonaSchema)
  .handler(({ data, context }) =>
    PersonaService.savePersona({ ...data, projectId: context.projectId }),
  );

export const deletePersona = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(deletePersonaSchema)
  .handler(async ({ data, context }) => {
    await PersonaService.deletePersona(context.projectId, data.id);
    return { deleted: true as const };
  });

export const setPromptMeta = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(setPromptMetaSchema)
  .handler(({ data, context }) =>
    PersonaService.setPromptMeta({ ...data, projectId: context.projectId }),
  );

export const suggestPersonas = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(suggestPersonasSchema)
  .handler(({ data, context }) =>
    PersonaService.suggestPersonas(context.projectId, data.maxCostUsd, context),
  );

export const suggestPersonaPrompts = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(personaPromptsSchema)
  .handler(({ data, context }) =>
    PersonaService.suggestPersonaPrompts(
      context.projectId,
      data.personaId,
      data.maxCostUsd,
      context,
    ),
  );
