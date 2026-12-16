import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { runAiPilotTurn } from '../../../../utils/ai-pilot/engine';
import { db } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/rate-limit';

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? '';
  const token = getHeader(event, 'x-visitor-token') ?? '';
  if (!id || !token) {
    throw createError({ statusCode: 401, statusMessage: 'Token de visitante requerido' });
  }
  await rateLimit(`public-support-msg:${id}`, 20, 60_000);

  const body = await readBody<{ text?: string }>(event);
  const text = String(body?.text ?? '').trim();
  if (!text) {
    throw createError({ statusCode: 400, statusMessage: 'Mensaje vacío' });
  }

  const convRef = db().collection('conversations').doc(id);
  const convSnap = await convRef.get();
  if (!convSnap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Conversación no encontrada' });
  }
  const conv = convSnap.data()!;
  if (conv.visitor_token !== token) {
    throw createError({ statusCode: 403, statusMessage: 'Token inválido' });
  }
  if (conv.status === 'resolved') {
    throw createError({ statusCode: 410, statusMessage: 'Conversación cerrada' });
  }

  const now = Timestamp.now();
  const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
  const senderName = String(conv.member_name ?? 'Visitante');
  const isAutoMemberTurn = conv.ai_mode === 'auto';
  const msgRef = convRef.collection('messages').doc();

  await db().runTransaction(async (tx) => {
    tx.set(msgRef, {
      conversation_id: id,
      sender: 'member',
      sender_name: senderName,
      text,
      created_at: now,
      read: false,
      expires_at: expiresAt,
    });
    const convUpdate: Record<string, unknown> = {
      last_message_at: now,
      last_message_preview: text.slice(0, 120),
      expires_at: expiresAt,
    };
    if (!isAutoMemberTurn) {
      convUpdate.unread_staff = FieldValue.increment(1);
    }
    tx.update(convRef, convUpdate);
  });

  if (isAutoMemberTurn) {
    event.waitUntil(runAiPilotTurn(id));
  }

  return {
    id: msgRef.id,
    conversationId: id,
    sender: 'member' as const,
    senderName,
    text,
    createdAt: now.toMillis(),
    read: false,
  };
});
