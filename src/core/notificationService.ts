import {
  AlertEvent,
  NotificationChannel,
  NotificationChannelConfig,
  NotificationDeliveryEntry,
  NotificationEnvAvailability,
} from './phase2Types';

export function getNotificationEnvAvailability(): NotificationEnvAvailability {
  const emailReady = Boolean(process.env.RESEND_API_KEY?.trim());
  const twilioBaseReady = Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() && process.env.TWILIO_AUTH_TOKEN?.trim()
  );
  const smsReady = twilioBaseReady && Boolean(process.env.TWILIO_FROM_NUMBER?.trim());
  const whatsappReady =
    twilioBaseReady && Boolean(process.env.TWILIO_WHATSAPP_FROM?.trim());

  return {
    EMAIL: emailReady,
    SMS: smsReady,
    WHATSAPP: whatsappReady,
  };
}

export async function dispatchChannelNotification(params: {
  notificationId: string;
  alert: AlertEvent;
  channel: NotificationChannel;
  config: NotificationChannelConfig;
}): Promise<NotificationDeliveryEntry> {
  const { notificationId, alert, channel, config } = params;
  const nowIso = new Date().toISOString();
  const availability = getNotificationEnvAvailability();

  const recipient =
    channel === 'EMAIL'
      ? config.recipientEmail.trim()
      : channel === 'SMS'
      ? config.recipientSms.trim()
      : config.recipientWhatsApp.trim();

  if (!availability[channel]) {
    return {
      notificationId,
      alertId: alert.alertId,
      channel,
      recipient: recipient || 'Unset',
      status: 'NOT_CONFIGURED',
      message: 'Notification integration not configured.',
      timestampIso: nowIso,
    };
  }

  if (!recipient) {
    return {
      notificationId,
      alertId: alert.alertId,
      channel,
      recipient: 'Unset',
      status: 'SKIPPED',
      message: `No ${channel} recipient configured for this session.`,
      timestampIso: nowIso,
    };
  }

  const subject = `[WindowWise ${alert.severityLabel}] ${alert.stationId} (${alert.layer})`;
  const textBody = `${subject}\n${alert.reason}\nEvidence: ${alert.evidence}\nExpires: ${alert.expiresAtIso}`;

  try {
    if (channel === 'EMAIL') {
      const apiKey = process.env.RESEND_API_KEY!.trim();
      const from =
        process.env.RESEND_FROM_EMAIL?.trim() ||
        'WindowWise Alerts <alerts@windowwise.local>';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [recipient],
          subject,
          text: textBody,
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        return {
          notificationId,
          alertId: alert.alertId,
          channel,
          recipient,
          status: 'FAILED',
          message: `Resend HTTP ${res.status}: ${errText.slice(0, 120)}`,
          timestampIso: nowIso,
        };
      }
      return {
        notificationId,
        alertId: alert.alertId,
        channel,
        recipient,
        status: 'SENT',
        message: `Dispatched ${channel} notification for ${alert.alertId}.`,
        timestampIso: nowIso,
      };
    }

    // Twilio SMS or WhatsApp
    const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
    const token = process.env.TWILIO_AUTH_TOKEN!.trim();
    const fromNumber =
      channel === 'WHATSAPP'
        ? process.env.TWILIO_WHATSAPP_FROM!.trim()
        : process.env.TWILIO_FROM_NUMBER!.trim();
    const toNumber =
      channel === 'WHATSAPP' && !recipient.startsWith('whatsapp:')
        ? `whatsapp:${recipient}`
        : recipient;

    const form = new URLSearchParams();
    form.set('From', fromNumber);
    form.set('To', toNumber);
    form.set('Body', textBody);

    const authHeader = Buffer.from(`${sid}:${token}`).toString('base64');
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      return {
        notificationId,
        alertId: alert.alertId,
        channel,
        recipient,
        status: 'FAILED',
        message: `Twilio HTTP ${res.status}: ${errText.slice(0, 120)}`,
        timestampIso: nowIso,
      };
    }

    return {
      notificationId,
      alertId: alert.alertId,
      channel,
      recipient,
      status: 'SENT',
      message: `Dispatched ${channel} notification for ${alert.alertId}.`,
      timestampIso: nowIso,
    };
  } catch (err) {
    return {
      notificationId,
      alertId: alert.alertId,
      channel,
      recipient,
      status: 'FAILED',
      message: err instanceof Error ? err.message : 'Notification dispatch failed.',
      timestampIso: nowIso,
    };
  }
}
