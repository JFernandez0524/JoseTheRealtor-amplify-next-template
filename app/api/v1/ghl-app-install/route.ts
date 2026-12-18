import { NextResponse } from 'next/server';
import { verifyGhlWebhookSignature } from '@/app/utils/ghlWebhookSignature';

// Store processed webhook IDs
const processedWebhooks = new Set<string>();

export async function POST(req: Request) {
  try {
    const rawBody = Buffer.from(await req.arrayBuffer());

    // 1. Verify webhook signature before parsing body
    const signature = req.headers.get('x-ghl-signature');
    const kid = req.headers.get('x-ghl-signature-kid');
    const verification = await verifyGhlWebhookSignature(rawBody, signature, kid);
    if (!verification.ok) {
      console.error('Invalid webhook signature:', verification.reason);
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }

    const body = JSON.parse(rawBody.toString('utf8'));

    // 2. Check for duplicates
    if (body.webhookId && processedWebhooks.has(body.webhookId)) {
      console.log('Duplicate webhook, skipping:', body.webhookId);
      return NextResponse.json({ message: 'Already processed' });
    }

    console.log('App Install webhook payload:', JSON.stringify(body, null, 2));

    const { type, appId, locationId, companyId, userId, installType } = body;

    if (type === 'INSTALL') {
      // 3. Process asynchronously
      setImmediate(() => {
        processAppInstall(body);
      });

      // 4. Mark as processed
      if (body.webhookId) {
        processedWebhooks.add(body.webhookId);
      }
    }

    // 5. Respond immediately
    return NextResponse.json({ success: true });

  } catch (error: any) {
    console.error('App install webhook error:', error);
    // Return 200 even for processing errors
    return NextResponse.json({ success: false, error: 'Processing failed' });
  }
}

async function processAppInstall(body: any) {
  try {
    const {
      appId,
      locationId,
      companyId,
      userId,
      installType,
      companyName,
    } = body;

    console.log(`App installed: ${installType} - Location: ${locationId}, Company: ${companyId}, User: ${userId}`);

    // The actual OAuth token exchange and field provisioning happens via the standard
    // /api/v1/oauth/callback route when the user completes the authorization flow.
    // This webhook is a server-side notification that the app was installed.
    //
    // Log for audit purposes — no action needed here since the OAuth callback handles setup.
    console.log('App install details:', {
      appId,
      locationId,
      companyId,
      userId,
      installType,
      companyName,
      installedAt: new Date().toISOString(),
    });

    console.log('Successfully processed app install webhook:', body.webhookId);
  } catch (error) {
    console.error('Failed to process app install webhook:', body.webhookId, error);
  }
}
