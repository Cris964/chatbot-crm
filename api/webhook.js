import { createClient } from '@supabase/supabase-js';
import { processMediaMessage } from './_mediaHelper.js';


/** Agrega un mensaje releyendo la conversación justo antes de escribir, con reintento.
 *  Evita que dos fotos que llegan a la vez se pisen (la segunda escribe sobre la primera). */
async function appendMessageSafe(supabase, conversationId, node) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const { data } = await supabase.from('conversations').select('messages').eq('id', conversationId).single();
    const msgs = data?.messages || [];
    if (node.meta_id && msgs.some(m => m.meta_id === node.meta_id)) return msgs;
    if (!node.meta_id && msgs.some(m => m.timestamp === node.timestamp && m.content === node.content)) return msgs;
    const next = [...msgs, node];
    await supabase.from('conversations').update({ messages: next, updated_at: new Date().toISOString() }).eq('id', conversationId);
    const { data: verify } = await supabase.from('conversations').select('messages').eq('id', conversationId).single();
    const ok = (verify?.messages || []).some(m => node.meta_id ? m.meta_id === node.meta_id : (m.timestamp === node.timestamp && m.content === node.content));
    if (ok) return verify.messages;
    await new Promise(r => setTimeout(r, 90 + attempt * 130));
  }
  return null;
}

export default async function handler(req, res) {
  // Sub-API de soporte montada aquí para no exceder el límite de funciones de Vercel.
  if (req.query?.route === 'support' || req.query?.route === 'kanba' || req.query?.route === 'remarketing') {
    const { default: routeSubApi } = await import('./_supportRouter.js');
    return routeSubApi(req.query.route, req, res);
  }

  // CORS Definitions
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');

  if (req.method === 'OPTIONS' || req.method === 'HEAD') {
    return res.status(200).end();
  }

  // TIKTOK SITE VERIFICATION FILE
  if (
    req.query?.tiktok_verify ||
    req.query?.challenge === '07mg5DGK2MK2mHUxMTjzRnMdWZJcTwgt' ||
    (req.url && (req.url.includes('tiktok07mg5DGK2MK2mHUxMTjzRnMdWZJcTwgt') || req.url.includes('07mg5DGK2MK2mHUxMTjzRnMdWZJcTwgt')))
  ) {
    res.setHeader('Content-Type', 'text/plain');
    return res.status(200).send('tiktok-developers-site-verification=07mg5DGK2MK2mHUxMTjzRnMdWZJcTwgt');
  }

  // TIKTOK OAUTH CALLBACK
  if (req.query?.code || (req.url && req.url.includes('callback'))) {
    console.log('[TIKTOK OAUTH CALLBACK RECEIVED]', req.query);
    return res.redirect(302, '/settings?tiktok_auth=success');
  }

  // WEBHOOK VERIFICATION (META & TIKTOK)
  if (req.method === 'GET') {
    if (req.query?.challenge || req.query?.['hub.challenge']) {
      console.log('[TIKTOK / META GET VERIFIED]', req.query);
      return res.status(200).send(req.query.challenge || req.query['hub.challenge']);
    }
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const VERIFY_TOKEN = process.env.META_VERIFY_TOKEN || 'nexus_secure_123';

    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
      console.log('WEBHOOK_VERIFIED');
      return res.status(200).send(challenge);
    } else {
      return res.status(200).send('OK');
    }
  }

  // INCOMING MESSAGES
  if (req.method === 'POST') {
    try {
      const body = req.body || {};

      // Handle TikTok Verification & Test Events immediately
      if (
        body.event === 'endpoint.verify' ||
        body.challenge ||
        body.content?.challenge ||
        body.event === 'test' ||
        body.type === 'test' ||
        body.client_key ||
        body.event_type === 'test' ||
        (body.event && !body.entry && !body.object)
      ) {
        const challenge = body.challenge || body.content?.challenge || req.query?.challenge;
        console.log('[TIKTOK TEST / VERIFY SUCCESS]', body);
        return res.status(200).json({
          status: 'success',
          challenge: challenge,
          message: 'TikTok webhook endpoint verified'
        });
      }

      if (!['whatsapp_business_account', 'page', 'instagram', 'tiktok'].includes(body?.object) && !body?.entry) {
        return res.status(200).send('OK');
      }

      let messageObj, senderPhone, senderName, recipientId, channel;
      const entry = body.entry?.[0];

      if (body.object === 'whatsapp_business_account') {
          const changes = entry?.changes?.[0]?.value;
          
          // Handle message delivery statuses (e.g. failed templates)
          if (changes?.statuses && changes.statuses.length > 0) {
              const status = changes.statuses[0];
              if (status.status === 'failed') {
                  const errorCode = status.errors?.[0]?.code || 'Desconocido';
                  const errorTitle = status.errors?.[0]?.title || 'Error de entrega';
                  const recipient = status.recipient_id;
                  const wamid = status.id;
                  
                  // Initialize Supabase admin client to log the error
                  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
                  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
                  const supabaseAdmin = createClient(supabaseUrl, supabaseKey);
                  
                  // Find the conversation by recipient
                  const { data } = await supabaseAdmin.from('conversations').select('id, messages').eq('user_phone', recipient).limit(1);
                  if (data && data.length > 0) {
                      const chat = data[0];
                      const errorNode = {
                          role: 'agent',
                          content: `[SISTEMA]: ❌ Error de Meta al entregar el mensaje anterior a este cliente. Código: ${errorCode}. Motivo: ${errorTitle}. (Probablemente faltaron variables o la plantilla fue rechazada)`,
                          timestamp: new Date().toISOString()
                      };
                      await supabaseAdmin.from('conversations').update({
                          messages: [...(chat.messages || []), errorNode],
                          updated_at: new Date().toISOString()
                      }).eq('id', chat.id);
                  }
              }
              return res.status(200).send('Status received');
          }

          if (!changes || !changes.messages || changes.messages.length === 0) return res.status(200).send('No message payload');
          messageObj = changes.messages[0];
          senderPhone = messageObj.from;
          if (!senderPhone && messageObj.id) {
              try {
                  const decodedId = Buffer.from(messageObj.id.replace('wamid.', ''), 'base64').toString('utf-8');
                  const match = decodedId.match(/([A-Z]{2}\.\d+|\d{10,16})/);
                  if (match) senderPhone = match[1];
              } catch(e) {
                  console.error('[WAMID DECODE ERROR]', e);
              }
          }
          if (senderPhone) senderPhone = senderPhone.replace(/^[A-Z]{2}\./, '');
          senderName = changes.contacts?.[0]?.profile?.name || 'Cliente';
          recipientId = changes.metadata?.phone_number_id;
          channel = 'whatsapp';
      } else if (body.object === 'page' || body.object === 'instagram') {
          const messaging = entry?.messaging?.[0];
          if (!messaging || (!messaging.message && !messaging.postback)) return res.status(200).send('No message');
          
          messageObj = messaging.message || { text: messaging.postback?.payload || '' };
          messageObj.id = messageObj.mid || `mid.${Date.now()}`;
          messageObj.from = messaging.sender.id;
          
          if (messageObj.text && !messageObj.type) {
              messageObj.type = 'text';
              messageObj.text = { body: messageObj.text };
          }
          
          senderPhone = messaging.sender.id; // PSID / IGSID
          senderName = 'Cliente (Redes)';
          recipientId = messaging.recipient.id;
          channel = body.object === 'page' ? 'messenger' : 'instagram';
      }
      
      const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
      const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      const supabase = createClient(supabaseUrl, supabaseKey);

      let extraMessages = [];
      if (Array.isArray(body?.entry)) {
        for (const e of body.entry) {
          for (const c of e?.changes || []) {
            const v = c?.value;
            if (v && Array.isArray(v.messages) && v.messages.length > 1) {
              extraMessages = v.messages.slice(1);
            }
          }
        }
      }
      let textResponse = messageObj.text?.body;
      let adHeadline = messageObj.referral?.headline || messageObj.referral?.body || null;
      let adId = messageObj.referral?.source_id || null;
      if (messageObj.referral) {
          const headline = adHeadline ? ` "${adHeadline}"` : '';
          textResponse = (textResponse || '') + `

[SISTEMA: El cliente viene de un Anuncio de Meta${headline}. REGLA DE PRIORIDAD: El producto real de interés es el del título de este anuncio publicitario${headline ? ' (' + adHeadline + ')' : ''}. Dale PRIORIDAD ABSOLUTA al título del anuncio sobre cualquier texto predeterminado del cliente si difieren.]`;
          if (messageObj.referral.image_url) {
              messageObj._mediaUrl = messageObj.referral.image_url;
              messageObj._mediaType = 'image';
          }
      }
      
      // Manejo Multimedia (Audio / Imagen / Video)
      if (!textResponse && messageObj.type !== 'text') {
        try {
            const tempClient = await supabase.from('clients').select('*').eq('phone_number_id', recipientId).single();
            const whatsappToken = tempClient?.data?.whatsapp_token;
            const openAiKey = tempClient?.data?.openai_key || process.env.OPENAI_API_KEY;
            
            // Ahorro de Whisper: si el asesor está atendiendo (IA en pausa),
            // no se transcribe el audio; el chat muestra una nota neutra.
            let manualMode = tempClient?.data?.active === false;
            if (!manualMode && senderPhone) {
              const { data: convState } = await supabase
                .from('conversations')
                .select('needs_human')
                .eq('client_id', tempClient?.data?.id || '')
                .eq('user_phone', senderPhone)
                .maybeSingle();
              manualMode = convState?.needs_human === true;
            }

            const isAudio = messageObj.type === 'audio' || messageObj.type === 'voice';

            if (whatsappToken) {
               // En modo manual el audio se sube igual (para escucharlo) pero no se transcribe.
               const mediaResult = await processMediaMessage(
                 messageObj, whatsappToken, openAiKey, supabase, recipientId,
                 { transcribe: !(manualMode && isAudio) }
               );
               if (typeof mediaResult === 'object' && mediaResult !== null) {
                  textResponse = mediaResult.text;
                  messageObj._mediaUrl = mediaResult.mediaUrl;
                  messageObj._mediaType = mediaResult.mediaType;
               } else {
                  textResponse = mediaResult;
               }
            } else {
               textResponse = '[Multimedia: No se pudo obtener token para descargar]';
            }
        } catch (mediaError) {
            textResponse = `[DEBUG MEDIA ERROR]: ${mediaError.message}`;
        }
      } else if (!textResponse) {
        textResponse = `[DEBUG FALLBACK PAYLOAD]: ${JSON.stringify(messageObj)}`;
      }
      const messageId = messageObj.id;

      console.log(`[WHATSAPP WEBHOOK] Nuevo mensaje de ${senderName} (${senderPhone}) ID: ${messageId}: ${textResponse}`);

      // --- ESCUDO ATÓMICO ---
      try {
        const { error: lockError } = await supabase
          .from('processed_messages')
          .insert([{ id: messageId }]);
        
        if (lockError && lockError.code === '23505') { 
            console.log(`[BLOQUEO ATÓMICO] Mensaje ${messageId} ya en proceso. Abortando.`);
            return res.status(200).send('ALREADY_PROCESSING');
        }
      } catch (e) {
        console.error('[LOCK EXCEPTION]', e);
      }

      // 1. Identificar cliente por recipientId (multi-tenant)
      console.log(`[DEBUG] recipientId recibido: "${recipientId}" - Canal: ${channel}`);
      console.log(`[DEBUG] supabaseUrl: ${supabaseUrl ? 'SET' : 'MISSING'}`);
      console.log(`[DEBUG] supabaseKey type: ${process.env.SUPABASE_SERVICE_ROLE_KEY ? 'SERVICE_ROLE' : 'ANON'}`);

      let clientQuery = supabase.from('clients')
        .select('id, user_id, active, prompt, model, whatsapp_token, name, phone_number_id, facebook_page_id, instagram_account_id, facebook_access_token')
        .or(`phone_number_id.eq.${recipientId},facebook_page_id.eq.${recipientId},instagram_account_id.eq.${recipientId}`);
      
      const { data: clients, error: clientErr } = await clientQuery.limit(1);

      console.log(`[DEBUG] clients encontrados: ${clients?.length || 0}, error: ${clientErr?.message || 'none'}`);

      let clientId = null;
      let userId = null;
      if (clients && clients.length > 0) {
        clientId = clients[0].id;
        userId = clients[0].user_id;
        console.log(`[DEBUG] clientId: ${clientId}`);
        
        if (channel === 'messenger' && clients[0].facebook_access_token && senderName === 'Cliente (Redes)') {
            try {
                const fbRes = await fetch(`https://graph.facebook.com/${senderPhone}?fields=first_name,last_name&access_token=${clients[0].facebook_access_token}`);
                const fbData = await fbRes.json();
                if (fbData && fbData.first_name) {
                    senderName = `${fbData.first_name} ${fbData.last_name || ''}`.trim();
                }
            } catch (e) {
                console.error('[FB GRAPH API ERROR]', e);
            }
        }
      } else {
        // Fallback: si no hay match por phone_number_id, listar todos los clientes para debug
        const { data: allClients } = await supabase.from('clients').select('id, name, phone_number_id').limit(10);
        console.log(`[DEBUG] Todos los clientes en DB: ${JSON.stringify(allClients)}`);
      }

      if (!clientId) {
        console.error(`[WEBHOOK ERROR] No se encontró cliente para recipientId: ${recipientId} (Channel: ${channel}). Ignorando.`);
        // Escribir a la base de datos para debugging
        try { await supabase.from('processed_messages').insert([{ id: `DEBUG_MISSING_ID_${recipientId}` }]); } catch(e){}
        return res.status(200).send('CLIENT_NOT_FOUND');
      }

      // 2. Gestionar Conversación
      await new Promise(res => setTimeout(res, Math.random() * 2500));
      let { data: existingChats, error: chatErr } = await supabase
        .from('conversations')
        .select('id, messages, needs_human')
        .eq('client_id', clientId || '')
        .eq('user_phone', senderPhone)
        .limit(1);

      if (chatErr) throw chatErr;

      let finalMessages = [];
      let conversationId = null;

      let quotedText = '';
      let quotedMeta = null;
      if (messageObj.context && messageObj.context.id && existingChats && existingChats.length > 0) {
        const chat = existingChats[0];
        const quotedMsg = (chat.messages || []).find(m => 
            m.meta_id === messageObj.context.id || 
            (m.sent_meta && m.sent_meta.some(sm => sm.id === messageObj.context.id))
        );
        if (quotedMsg) {
          let specificMeta = quotedMsg.sent_meta ? quotedMsg.sent_meta.find(sm => sm.id === messageObj.context.id) : null;
          
          if (specificMeta) {
              if (specificMeta.type === 'image') {
                  quotedMeta = { type: 'image', media_url: specificMeta.content };
                  quotedText = '';
              } else if (specificMeta.type === 'video') {
                  quotedMeta = { type: 'video', media_url: specificMeta.content };
                  quotedText = '';
              } else if (specificMeta.type === 'text') {
                  quotedMeta = { type: 'text', text: String(specificMeta.content || '').slice(0, 120) };
                  quotedText = '';
              }
          } else if (quotedMsg.media_url && quotedMsg.media_type === 'image') {
            quotedMeta = { type: 'image', media_url: quotedMsg.media_url };
            quotedText = '';
          } else if ((quotedMsg.content || quotedMsg.text || '').includes('[SEND_IMAGE:')) {
            const match = (quotedMsg.content || quotedMsg.text || '').match(/\[SEND_IMAGE:\s*(https?:\/\/[^\]]+)\]/i);
            if (match) {
              quotedMeta = { type: 'image', media_url: match[1] };
              quotedText = '';
            } else {
              quotedMeta = { type: 'text', text: String(quotedMsg.content || quotedMsg.text || '').slice(0, 120) };
              quotedText = '';
            }
          } else {
            quotedMeta = { type: 'text', text: String(quotedMsg.content || quotedMsg.text || '').slice(0, 120) };
            quotedText = '';
          }
        } else {
          quotedText = '';
        }
      }

      const newMsgNode = {
        role: 'user',
        content: textResponse || '',
        timestamp: new Date().toISOString(),
        meta_id: messageId,
        ...(messageObj._mediaUrl && { media_url: messageObj._mediaUrl }),
        ...(messageObj._mediaType && { media_type: messageObj._mediaType }),
        ...(quotedMeta && { reply_to: quotedMeta })
      };

      if (existingChats && existingChats.length > 0) {
        const chat = existingChats[0];
        // Idempotencia Backup
        if ((chat.messages || []).some(m => m.meta_id === messageId)) {
          return res.status(200).send('DUPLICATE_IGNORED');
        }

        const merged = await appendMessageSafe(supabase, chat.id, newMsgNode);
        finalMessages = merged || [...(chat.messages || []), newMsgNode];
        const updateData = { channel: channel };
        if (senderName && senderName !== 'Cliente') updateData.user_name = senderName;
        if (Object.keys(updateData).length) await supabase.from('conversations').update(updateData).eq('id', chat.id);
        conversationId = chat.id;
      } else {
        finalMessages = [newMsgNode];
        
        // Auto-assign to an asesor in round-robin order
        let assignedUserId = null;
        if (clientId) {
            const { data: members } = await supabase.from('team_members').select('user_id').eq('client_id', clientId).eq('status', 'activo').neq('role', 'admin').order('id', { ascending: true });
            if (members && members.length > 0) {
                const { count } = await supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('client_id', clientId);
                const idx = (count || 0) % members.length;
                assignedUserId = members[idx].user_id;
            }
        }
        
        const { data: insertedChat, error: insertErr } = await supabase.from('conversations').insert([{
          assigned_to: assignedUserId,
          user_phone: senderPhone,
          user_name: senderName,
          messages: finalMessages,
          client_id: clientId,
          user_id: userId,
          channel: channel
        }]).select('id').single();
        if (insertErr) {
            try { await supabase.from('processed_messages').insert([{ id: 'INSERT_ERR_' + String(insertErr.message).substring(0, 50) }]); } catch(e){}
        }
        conversationId = insertedChat?.id;
      }

      // Mensajes extra del mismo lote (varias fotos): se guardan todos antes de la IA.
      if (extraMessages.length && conversationId) {
        const waTok = clients?.[0]?.whatsapp_token || process.env.WHATSAPP_TOKEN;
        const oaKey = clients?.[0]?.openai_key || process.env.OPENAI_API_KEY;
        for (const em of extraMessages) {
          try {
            let content = em.text?.body || '';
            let mediaUrl, mediaType;
            if (!content && em.type && em.type !== 'text' && waTok) {
              const mr = await processMediaMessage(em, waTok, oaKey, supabase, recipientId, { transcribe: false });
              if (mr && typeof mr === 'object') { content = mr.text; mediaUrl = mr.mediaUrl; mediaType = mr.mediaType; }
              else content = mr;
            }
            if (!content) continue;
            const node = { role: 'user', content, timestamp: new Date().toISOString(), meta_id: em.id,
              ...(mediaUrl && { media_url: mediaUrl }), ...(mediaType && { media_type: mediaType }) };
            await appendMessageSafe(supabase, conversationId, node);
            finalMessages.push(node);
            try { await supabase.from('processed_messages').insert([{ id: em.id }]); } catch (e) {}
          } catch (e) { console.error('[EXTRA MSG]', e); }
        }
      }

      // 3. AUTO-CREATE LEAD — Siempre que llegue un mensaje, upsert al pipeline
      if (clientId) {
        try {
          const { data: existingLead } = await supabase
            .from('leads')
            .select('id, stage, score, value, source')
            .eq('client_id', clientId)
            .eq('phone', senderPhone)
            .maybeSingle();
          
          const leadSource = adHeadline ? `Meta Ad: ${adHeadline}` : (channel === 'whatsapp' ? 'WhatsApp' : channel === 'messenger' ? 'Messenger' : 'Instagram');

          if (existingLead) {
            const textLower = (textResponse || '').toLowerCase();
            let nextStage = existingLead.stage || 'Nuevo';
            let nextScore = existingLead.score || 10;

            const isPriceOrProductInquiry = ['precio', 'cuanto', 'cuánto', 'vale', 'costo', 'tienes', 'disponible', 'catalogo', 'catálogo', 'morral', 'colores', 'fotos', 'foto', 'referencia', 'me interesa', 'me interesan', 'me gustaría', 'me gustaria', 'quiero', 'quisiera', 'necesito', 'busco', 'tienen', 'de estos', 'de estes', 'estos', 'estan', 'están', 'cuantos'].some(k => textLower.includes(k));
            const isNegotiationOrShipping = ['envio', 'envío', 'domicilio', 'medios de pago', 'cuenta', 'nequi', 'bancolombia', 'daviplata', 'pago contraentrega', 'como pago', 'cómo pago', 'donde transfiero', 'donde consigno', 'separar', 'comprar', 'super', 'me gustaría esos', 'me gustaria esos', 'los llevo', 'hacer el pedido', 'hacer la compra', 'total', 'consignar', 'transferir', 'comprobante', 'pagar', 'cuanto seria', 'cuánto sería', 'me mandas'].some(k => textLower.includes(k));

            if (nextStage === 'Nuevo' || nextStage === 'Contactado') {
              if (isNegotiationOrShipping) {
                nextStage = 'Negociación';
                nextScore = 75;
              } else if (isPriceOrProductInquiry) {
                nextStage = 'Interesado';
                nextScore = 50;
              }
            } else if (nextStage === 'Interesado' && isNegotiationOrShipping) {
              nextStage = 'Negociación';
              nextScore = 75;
            }

            const updateData = {
              name: senderName,
              stage: nextStage,
              score: nextScore
            };
            if (adHeadline && (!existingLead.source || !existingLead.source.startsWith('Meta Ad'))) {
              updateData.source = leadSource;
            }
            await supabase.from('leads').update(updateData).eq('id', existingLead.id);
            console.log(`[LEAD PIPELINE AUTO] ${senderName} (${senderPhone}) → ${nextStage} (${nextScore}%)`);
          } else {
            await supabase.from('leads').insert([{
              client_id: clientId,
              phone: senderPhone,
              name: senderName,
              stage: 'Nuevo',
              score: 10,
              source: leadSource,
              value: '$0',
              status: 'active',
              created_at: new Date().toISOString()
            }]);
            console.log(`[LEAD CREADO] ${senderName} (${senderPhone}) → Nuevo | ${leadSource}`);
          }
        } catch(leadErr) {
          console.error('[LEAD AUTO-PROGRESSION ERROR]', leadErr);
        }
      }

      // 3.1 AUTO-DETECT SALES & PAYMENT RECEIPTS (AI Vision & NLP)
      if (clientId && conversationId) {
        try {
          const { detectAndProcessSale } = await import('./_saleDetector.js');
          await detectAndProcessSale({
            supabase,
            clientId,
            conversationId,
            senderPhone,
            senderName,
            messageObj,
            textResponse,
            channel,
            openRouterKey: process.env.OPENROUTER_API_KEY,
            openAiKey: process.env.OPENAI_API_KEY
          });
        } catch(saleErr) {
          console.error('[SALE AUTO-DETECT ERROR]', saleErr);
        }
      }

      // 4. AI Dispatch — Shared AI Helper
      const isNeedsHuman = existingChats?.[0]?.needs_human === true;
      let messageQueue = [];

      if (clients?.[0]?.active !== false && conversationId && !isNeedsHuman) {
          try {
            const { data: curLead } = await supabase.from('leads').select('id, stage').eq('client_id', clientId).eq('phone', senderPhone).maybeSingle();
            if (curLead && (curLead.stage === 'Nuevo' || !curLead.stage)) {
              await supabase.from('leads').update({ stage: 'Contactado', score: 25 }).eq('id', curLead.id);
              console.log(`[LEAD AUTO-CONTACTADO POR IA] ${senderPhone} → Contactado`);
            }
          } catch(e) {}
          const { dispatchToAI } = await import('./_aiHelper.js');
          try {
              messageQueue = await dispatchToAI({
                  supabase,
                  clientId,
                  clientSetup: clients[0],
                  openRouterKey: process.env.OPENROUTER_API_KEY,
                  conversationId,
                  finalMessages,
                  senderName,
                  senderPhone,
                  channel
              });
          } catch(aiError) {
              console.error('[AI DISPATCH ERROR]', aiError);
              const { data: latest } = await supabase.from('conversations').select('messages').eq('id', conversationId).single();
              await supabase.from('conversations').update({
                  messages: [...(latest?.messages || []), { role: 'agent', content: `[SISTEMA]: Error IA: ${aiError.message || aiError}`, timestamp: new Date().toISOString() }],
                  updated_at: new Date().toISOString()
              }).eq('id', conversationId);
          }
      }

      // Enviar a WhatsApp / Messenger / Instagram
      const WHATSAPP_TOKEN = clients[0]?.whatsapp_token || process.env.WHATSAPP_TOKEN;
      const PHONE_NUMBER_ID = clients[0]?.phone_number_id || process.env.PHONE_NUMBER_ID;
      const FB_TOKEN = clients[0]?.facebook_access_token;
      let sentWamids = [];

      for (const msg of messageQueue) {
          if (channel === 'whatsapp' && WHATSAPP_TOKEN && PHONE_NUMBER_ID) {
              if (msg.type === 'text') {
                  const payload = { messaging_product: 'whatsapp', to: senderPhone, type: 'text', text: { body: msg.content } };
                  if (senderPhone.length > 14 && messageId) {
                      payload.context = { message_id: messageId };
                  }
                  
                  await fetch(`https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                  }).then(async r => {
                      const data = await r.json();
                      if (!r.ok) {
                          console.error('[WHATSAPP TEXT ERROR]', data);
                      } else if (data.messages && data.messages[0]) {
                          sentWamids.push({ id: data.messages[0].id, type: msg.type, content: msg.content });
                      }
                  });
              } else if (msg.type === 'image' || msg.type === 'video' || msg.type === 'document') {
                  const payload = { messaging_product: 'whatsapp', to: senderPhone, type: msg.type };
                  payload[msg.type] = { link: msg.content };
                  if (msg.type === 'document') {
                      payload[msg.type].filename = 'Documento.pdf';
                  }
                  if (senderPhone.length > 14 && messageId) {
                      payload.context = { message_id: messageId };
                  }
                  
                  await fetch(`https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                  }).then(async res => {
                    const data = await res.json();
                    if (!res.ok) {
                        console.error(`[WHATSAPP ${msg.type.toUpperCase()} ERROR]`, data);
                        await fetch(`https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`, {
                            method: 'POST',
                            headers: { 'Authorization': `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
                            body: JSON.stringify({ messaging_product: 'whatsapp', to: senderPhone, type: 'text', text: { body: `*(Error de sistema: No se pudo cargar el archivo multimedia)*` } })
                        });
                    } else if (data.messages && data.messages[0]) {
                        sentWamids.push({ id: data.messages[0].id, type: msg.type, content: msg.content });
                    }
                  }).catch(e => console.error('Media send error', e));
              }
          } else if ((channel === 'messenger' || channel === 'instagram') && FB_TOKEN) {
              let payload = { recipient: { id: senderPhone }, message: {} };
              if (msg.type === 'text') {
                  payload.message.text = msg.content;
              } else if (msg.type === 'image' || msg.type === 'video' || msg.type === 'document') {
                  payload.message.attachment = {
                      type: msg.type === 'document' ? 'file' : msg.type,
                        payload: { url: msg.content, is_reusable: true }
                  };
              }
              
              await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${FB_TOKEN}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload)
              }).then(async r => {
                  if (!r.ok) {
                      const errData = await r.json();
                      console.error(`[${channel.toUpperCase()} SEND ERROR]`, errData);
                  }
              }).catch(e => console.error('FB Media send error', e));
          } // closes else if channel === messenger
          
          const delay = msg.type === 'text' ? Math.max(2000, Math.min(3500, msg.content.length * 15)) : 1500;
          await new Promise(r => setTimeout(r, delay));
      } // closes for (const msg)

      if (sentWamids.length > 0 && conversationId) {
          try {
              const { data: latestChat } = await supabase.from('conversations').select('messages').eq('id', conversationId).single();
              if (latestChat && latestChat.messages && latestChat.messages.length > 0) {
                  const msgs = latestChat.messages;
                  msgs[msgs.length - 1].sent_meta = sentWamids;
                  await supabase.from('conversations').update({ messages: msgs }).eq('id', conversationId);
              }
          } catch (e) {
              console.error('Error saving sent_meta', e);
          }
      }

      return res.status(200).send('EVENT_RECEIVED');

  } catch (error) {
      console.error('[FATAL WEBHOOK ERROR]', error);
      return res.status(500).json({ error: 'Internal logic fail', details: error.message, stack: error.stack });
  }
} // closes if (req.method === 'POST')

return res.status(405).send('Method Not Allowed');
}