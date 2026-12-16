import { db } from '../../../../utils/db';

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? '';
  const token = getHeader(event, 'x-visitor-token') ?? '';
  if (!id || !token) {
    throw createError({ statusCode: 401, statusMessage: 'Token de visitante requerido' });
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

  const snap = await convRef
    .collection('messages')
    .orderBy('created_at', 'asc')
    .limit(100)
    .get();

  return {
    status: conv.status === 'resolved' ? ('resolved' as const) : ('open' as const),
    messages: snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        conversationId: id,
        sender: (data.sender === 'staff' || data.sender === 'ai' ? data.sender : 'member') as 'member' | 'staff' | 'ai',
        senderName: String(data.sender_name ?? ''),
        text: String(data.text ?? ''),
        createdAt: data.created_at?.toMillis?.() ?? Date.now(),
        read: Boolean(data.read),
      };
    }),
  };
});
