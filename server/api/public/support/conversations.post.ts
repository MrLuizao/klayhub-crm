import { randomBytes } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getAiPilotConfig, isWithinPilotSchedule } from '../../../utils/ai-pilot/config';
import { runAiPilotTurn } from '../../../utils/ai-pilot/engine';
import { getBusinessFeatures } from '../../../utils/config';
import { db } from '../../../utils/db';
import { rateLimit } from '../../../utils/rate-limit';

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'anon';
  await rateLimit(`public-support-start:${ip}`, 5, 60_000);

  const body = await readBody<{ name?: string; phone?: string; message?: string }>(event);
  const name = String(body?.name ?? '').trim();
  const phone = String(body?.phone ?? '').trim();
  const text = String(body?.message ?? '').trim();

  if (!name || !text) {
    throw createError({ statusCode: 400, statusMessage: 'Nombre y mensaje son requeridos' });
  }

  const [features, pilotCfg] = await Promise.all([
    getBusinessFeatures(),
    getAiPilotConfig(),
  ]);
  const autoPilotActive =
    Boolean(features.ai_autopilot?.enabled) &&
    pilotCfg.enabled &&
    isWithinPilotSchedule(pilotCfg);

  const visitorToken = randomBytes(24).toString('hex');
  const now = Timestamp.now();
  const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
  const convRef = db().collection('conversations').doc();
  const msgRef = convRef.collection('messages').doc();

  await db().runTransaction(async (tx) => {
    tx.set(convRef, {
      member_id: `visitor:${convRef.id}`,
      member_name: name,
      visitor_phone: phone || null,
      visitor_token: visitorToken,
      branch_id: 'default',
      status: 'open',
      ai_mode: autoPilotActive ? 'auto' : 'human',
      escalated: false,
      escalation_reason: null,
      ai_turns_count: 0,
      source: 'public_web',
      created_at: now,
      last_message_at: now,
      last_message_preview: text.slice(0, 120),
      unread_member: 0,
      unread_staff: autoPilotActive ? 0 : 1,
      expires_at: expiresAt,
    });
    tx.set(msgRef, {
      conversation_id: convRef.id,
      sender: 'member',
      sender_name: name,
      text,
      created_at: now,
      read: false,
      expires_at: expiresAt,
    });
  });

  if (autoPilotActive) {
    event.waitUntil(runAiPilotTurn(convRef.id));
  }

  return {
    conversationId: convRef.id,
    visitorToken,
    message: {
      id: msgRef.id,
      conversationId: convRef.id,
      sender: 'member' as const,
      senderName: name,
      text,
      createdAt: now.toMillis(),
      read: false,
    },
  };
});
