import { boundedString, Schema, standardSchema } from "@neobuni/contracts";
import {
  appendEvent,
  deleteKnowledgeChunkEmbedding,
  deleteKnowledgeChunkFtsEntries,
  deleteKnowledgeDocument,
  getKnowledgeDocumentDetail,
  listKnowledgeDocumentsVisible,
} from "@neobuni/db";
import { Effect } from "effect";

import { forbidden, procedure, procedureWithInput, requirePresent, routesFor } from "./shared";

const knowledgeRoute = routesFor(["Knowledge"]);
const documentIdInput = standardSchema(Schema.Struct({ documentId: boundedString({ min: 1 }) }));
const requireKnowledgeDocument = (profileId: string, documentId: string) =>
  requirePresent(getKnowledgeDocumentDetail(profileId, documentId), "knowledge_document", documentId, "Knowledge document not found");

export const knowledgeRouter = {
  list: procedure(
    "knowledge.list",
    knowledgeRoute(
      "GET",
      "/knowledge",
      "List knowledge documents",
      "Return knowledge documents visible to the current profile, including globally shared sources."
    ),
    (context) => listKnowledgeDocumentsVisible(context.profileId)
  ),
  get: procedureWithInput(
    "knowledge.get",
    knowledgeRoute("GET", "/knowledge/{documentId}", "Get a knowledge document", "Return one knowledge document with its chunks and extracted facts."),
    documentIdInput,
    (input, context) => requireKnowledgeDocument(context.profileId, input.documentId)
  ),
  remove: procedureWithInput(
    "knowledge.remove",
    knowledgeRoute(
      "DELETE",
      "/knowledge/{documentId}",
      "Delete a knowledge document",
      "Delete a profile-owned knowledge document together with its chunks, full-text entries, and embeddings."
    ),
    documentIdInput,
    (input, context) =>
      requireKnowledgeDocument(context.profileId, input.documentId).pipe(
        Effect.flatMap((detail) =>
          Effect.gen(function* () {
            if (detail.profileId !== context.profileId) {
              return yield* forbidden("Only profile-owned knowledge documents can be deleted");
            }
            const chunkIds = detail.chunks.map((chunk) => chunk.id);
            yield* deleteKnowledgeChunkFtsEntries(chunkIds);
            yield* Effect.all(
              chunkIds.map((chunkId) => deleteKnowledgeChunkEmbedding(chunkId).pipe(Effect.ignore)),
              { concurrency: "unbounded" }
            );
            yield* deleteKnowledgeDocument(input.documentId);
            yield* appendEvent(context.profileId, "knowledge.deleted", {
              documentId: input.documentId,
              chunkCount: detail.chunkCount,
              factCount: detail.factCount,
            });
            return { id: input.documentId };
          })
        )
      )
  ),
};
