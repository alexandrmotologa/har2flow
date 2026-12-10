import fs from 'node:fs';
import path from 'node:path';
import type { HarArchive, HarEntry } from '@har2flow/har-core';

function addNoiseEntries(
  entries: HarEntry[],
  origin: string,
  baseTs: number,
  count: number,
): void {
  const staticAssets = [
    { path: '/static/js/app.bundle.js', mime: 'application/javascript', type: 'script' },
    { path: '/static/js/vendor.chunk.js', mime: 'application/javascript', type: 'script' },
    { path: '/static/css/main.css', mime: 'text/css', type: 'stylesheet' },
    { path: '/static/fonts/inter-var.woff2', mime: 'font/woff2', type: 'font' },
    { path: '/static/img/logo-mark.svg', mime: 'image/svg+xml', type: 'image' },
    { path: '/static/img/avatar-placeholder.png', mime: 'image/png', type: 'image' },
    { path: '/static/js/charts.chunk.js.map', mime: 'application/json', type: 'other' },
  ];
  const trackers = [
    'https://www.google-analytics.com/g/collect?v=2&tid=G-99881122',
    'https://o45011.ingest.sentry.io/api/9912/envelope/',
    'https://api.segment.io/v1/t',
    'https://api-js.mixpanel.com/track/',
    'https://static.hotjar.com/c/hotjar-3321.js',
    'https://us.i.posthog.com/e/',
    'https://browser-intake-datadoghq.com/api/v2/logs',
    'https://px.ads.linkedin.com/collect/',
  ];

  for (let i = 0; i < count; i += 1) {
    const ts = new Date(baseTs + i * 35).toISOString();
    if (i % 5 === 0) {
      const trackerUrl = trackers[i % trackers.length]!;
      entries.push({
        startedDateTime: ts,
        time: 18,
        request: { method: 'POST', url: trackerUrl },
        response: { status: 204, content: { mimeType: 'text/plain', text: '' } },
      });
    } else if (i % 9 === 0) {
      entries.push({
        startedDateTime: ts,
        time: 9,
        request: { method: 'OPTIONS', url: `${origin}/api/v1/health` },
        response: { status: 204, headers: [{ name: 'Access-Control-Allow-Origin', value: '*' }] },
      });
    } else {
      const asset = staticAssets[i % staticAssets.length]!;
      entries.push({
        startedDateTime: ts,
        time: 22,
        _resourceType: asset.type,
        request: { method: 'GET', url: `${origin}${asset.path}?v=${i}` },
        response: {
          status: 200,
          headers: [{ name: 'Content-Type', value: asset.mime }],
          content: { mimeType: asset.mime, text: '/* static asset */' },
        },
      });
    }
  }
}

function buildErpInvoicesHar(): HarArchive {
  const origin = 'https://erp.northstar-steel.internal';
  const baseTs = Date.parse('2026-05-12T08:30:00.000Z');
  const entries: HarEntry[] = [];
  addNoiseEntries(entries, origin, baseTs, 110);

  const sessionCookie = 'erp_sid=sid_erp_7741a9c0e211';
  const csrfToken = 'csrf_meta_98b1c4d2e5f0';

  entries.push({
    startedDateTime: new Date(baseTs + 5000).toISOString(),
    time: 142,
    request: {
      method: 'POST',
      url: `${origin}/auth/login`,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      postData: {
        mimeType: 'application/json',
        text: JSON.stringify({
          email: 'ap-automation@northstar-steel.internal',
          password: 'ErpPortalPassword#2026',
        }),
      },
    },
    response: {
      status: 200,
      headers: [
        { name: 'Content-Type', value: 'application/json' },
        { name: 'Set-Cookie', value: `${sessionCookie}; Path=/; HttpOnly; Secure` },
      ],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          authenticated: true,
          userId: 'usr_409',
          defaultOrgId: 'org_88412',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 5400).toISOString(),
    time: 64,
    request: {
      method: 'GET',
      url: `${origin}/app/dashboard`,
      headers: [{ name: 'Cookie', value: sessionCookie }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
      content: {
        mimeType: 'text/html',
        text: `<!doctype html><html><head><meta name="csrf-token" content="${csrfToken}"></head><body>ERP Portal</body></html>`,
      },
    },
  });

  addNoiseEntries(entries, origin, baseTs + 6000, 60);

  entries.push({
    startedDateTime: new Date(baseTs + 9000).toISOString(),
    time: 88,
    request: {
      method: 'GET',
      url: `${origin}/api/v1/organizations/org_88412/invoices?status=OPEN`,
      headers: [{ name: 'Cookie', value: sessionCookie }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          orgId: 'org_88412',
          items: [
            {
              id: 'inv_9182',
              invoiceNumber: 'INV-2026-09182',
              vendor: 'Kestrel Freight Ltd',
              amountCents: 184500,
              currency: 'USD',
              status: 'OPEN',
              dueDate: '2026-06-01',
            },
            {
              id: 'inv_4401',
              invoiceNumber: 'INV-2026-04401',
              vendor: 'Boreal Logistics',
              amountCents: 62000,
              currency: 'USD',
              status: 'OPEN',
              dueDate: '2026-06-15',
            },
          ],
          totalCount: 2,
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 9600).toISOString(),
    time: 52,
    request: {
      method: 'GET',
      url: `${origin}/api/v1/invoices/inv_9182`,
      headers: [{ name: 'Cookie', value: sessionCookie }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          id: 'inv_9182',
          status: 'OPEN',
          amountCents: 184500,
          currency: 'USD',
          approvedBy: null,
          createdAt: '2026-05-01T14:22:10Z',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 10100).toISOString(),
    time: 49,
    request: {
      method: 'GET',
      url: `${origin}/api/v1/invoices/inv_4401`,
      headers: [{ name: 'Cookie', value: sessionCookie }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          id: 'inv_4401',
          status: 'PAID',
          amountCents: 62000,
          currency: 'EUR',
          approvedBy: 'usr_102',
          createdAt: '2026-04-28T09:11:00Z',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 11000).toISOString(),
    time: 195,
    request: {
      method: 'POST',
      url: `${origin}/api/v1/invoices/inv_9182/export`,
      headers: [
        { name: 'Cookie', value: sessionCookie },
        { name: 'x-csrf-token', value: csrfToken },
        { name: 'Content-Type', value: 'application/json' },
      ],
      postData: {
        mimeType: 'application/json',
        text: JSON.stringify({
          orgId: 'org_88412',
          format: 'pdf',
          includeLineItems: true,
        }),
      },
    },
    response: {
      status: 201,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          exportJobId: 'exp_5519',
          status: 'QUEUED',
          downloadUrl: 'https://erp.northstar-steel.internal/downloads/exp_5519.pdf',
        }),
      },
    },
  });

  addNoiseEntries(entries, origin, baseTs + 12000, 45);
  return {
    log: {
      version: '1.2',
      creator: { name: 'har2flow-sample-generator', version: '0.1.0' },
      entries,
    },
  };
}

function buildSaasAdminHar(): HarArchive {
  const origin = 'https://admin.cloudpulse.io';
  const baseTs = Date.parse('2026-05-14T11:00:00.000Z');
  const entries: HarEntry[] = [];
  addNoiseEntries(entries, origin, baseTs, 125);

  const jwt =
    'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhZG1pbl8xMSIsInNjb3BlIjoiYWRtaW46d3JpdGUifQ.sigSaaSAdmin99887766';

  entries.push({
    startedDateTime: new Date(baseTs + 6000).toISOString(),
    time: 118,
    request: {
      method: 'POST',
      url: `${origin}/oauth/token`,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      postData: {
        mimeType: 'application/json',
        text: JSON.stringify({
          grant_type: 'refresh_token',
          client_id: 'admin_console_web',
          refresh_token: 'rt_live_8812aa99bb44',
        }),
      },
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          access_token: jwt,
          refresh_token: 'rt_live_rotated_0021',
          expires_in: 3600,
          token_type: 'Bearer',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 6500).toISOString(),
    time: 74,
    request: {
      method: 'GET',
      url: `${origin}/api/v2/workspaces`,
      headers: [{ name: 'Authorization', value: `Bearer ${jwt}` }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          workspaces: [
            { id: 'ws_771a', name: 'Platform Core', plan: 'ENTERPRISE', seatsLimit: 50 },
            { id: 'ws_204b', name: 'QA Sandbox', plan: 'TEAM', seatsLimit: 10 },
          ],
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 7100).toISOString(),
    time: 61,
    request: {
      method: 'GET',
      url: `${origin}/api/v2/workspaces/ws_771a/members`,
      headers: [{ name: 'Authorization', value: `Bearer ${jwt}` }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          members: [
            { id: 'usr_901', role: 'OWNER', active: true },
            { id: 'usr_902', role: 'ADMIN', active: true },
          ],
        }),
      },
    },
  });

  addNoiseEntries(entries, origin, baseTs + 7500, 65);

  entries.push({
    startedDateTime: new Date(baseTs + 11000).toISOString(),
    time: 95,
    request: {
      method: 'POST',
      url: `${origin}/api/v2/workspaces/ws_771a/invites`,
      headers: [
        { name: 'Authorization', value: `Bearer ${jwt}` },
        { name: 'Content-Type', value: 'application/json' },
      ],
      postData: {
        mimeType: 'application/json',
        text: JSON.stringify({
          email: 'new-engineer@example.com',
          role: 'MEMBER',
        }),
      },
    },
    response: {
      status: 201,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          inviteId: 'invt_3029',
          status: 'PENDING',
          expiresAt: '2026-05-21T11:00:00Z',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 11800).toISOString(),
    time: 82,
    request: {
      method: 'PATCH',
      url: `${origin}/api/v2/workspaces/ws_771a/seats`,
      headers: [
        { name: 'Authorization', value: `Bearer ${jwt}` },
        { name: 'Content-Type', value: 'application/json' },
      ],
      postData: {
        mimeType: 'application/json',
        text: JSON.stringify({
          seatsLimit: 60,
          reason: 'Q2 engineering onboarding',
        }),
      },
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          workspaceId: 'ws_771a',
          seatsLimit: 60,
          updatedAt: '2026-05-14T11:00:12Z',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 12400).toISOString(),
    time: 67,
    request: {
      method: 'DELETE',
      url: `${origin}/api/v2/workspaces/ws_771a/invites/invt_3029`,
      headers: [{ name: 'Authorization', value: `Bearer ${jwt}` }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          deleted: true,
          inviteId: 'invt_3029',
        }),
      },
    },
  });

  addNoiseEntries(entries, origin, baseTs + 13000, 35);
  return {
    log: {
      version: '1.2',
      creator: { name: 'har2flow-sample-generator', version: '0.1.0' },
      entries,
    },
  };
}

function buildEcommerceFulfillmentHar(): HarArchive {
  const origin = 'https://ops.cartwright-fulfillment.com';
  const baseTs = Date.parse('2026-05-15T15:10:00.000Z');
  const entries: HarEntry[] = [];
  addNoiseEntries(entries, origin, baseTs, 115);

  const jwt =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ3aCI6IndobF9ldV93ZXN0Iiwicm9sZSI6ImZ1bGZpbGxtZW50In0.sigFulfill445566';

  entries.push({
    startedDateTime: new Date(baseTs + 5000).toISOString(),
    time: 98,
    request: {
      method: 'POST',
      url: `${origin}/api/auth/session`,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      postData: {
        mimeType: 'application/json',
        text: JSON.stringify({
          operatorCode: 'WH-EU-09',
          apiKey: 'op_key_99118877aa',
        }),
      },
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          token: jwt,
          warehouseId: 'wh_eu_09',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 5500).toISOString(),
    time: 79,
    request: {
      method: 'GET',
      url: `${origin}/api/v1/fulfillment/orders?status=READY_TO_SHIP&warehouse=wh_eu_09`,
      headers: [{ name: 'Authorization', value: `Bearer ${jwt}` }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          orders: [
            { id: 'ord_8812', carrier: 'DHL', weightGrams: 1450 },
            { id: 'ord_8813', carrier: 'UPS', weightGrams: 820 },
          ],
          next_cursor: 'cur_orders_p2_991a',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 6000).toISOString(),
    time: 71,
    request: {
      method: 'GET',
      url: `${origin}/api/v1/fulfillment/orders?status=READY_TO_SHIP&warehouse=wh_eu_09&cursor=cur_orders_p2_991a`,
      headers: [{ name: 'Authorization', value: `Bearer ${jwt}` }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          orders: [{ id: 'ord_8814', carrier: 'FEDEX', weightGrams: 2100 }],
          next_cursor: null,
        }),
      },
    },
  });

  addNoiseEntries(entries, origin, baseTs + 6400, 50);

  entries.push({
    startedDateTime: new Date(baseTs + 9000).toISOString(),
    time: 55,
    request: {
      method: 'GET',
      url: `${origin}/api/v1/fulfillment/orders/ord_8812`,
      headers: [{ name: 'Authorization', value: `Bearer ${jwt}` }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          id: 'ord_8812',
          status: 'READY_TO_SHIP',
          itemsCount: 3,
          destinationCountry: 'DE',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 9500).toISOString(),
    time: 48,
    request: {
      method: 'GET',
      url: `${origin}/api/v1/fulfillment/orders/ord_8813`,
      headers: [{ name: 'Authorization', value: `Bearer ${jwt}` }],
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          id: 'ord_8813',
          status: 'PACKED',
          itemsCount: 1,
          destinationCountry: 'FR',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 10100).toISOString(),
    time: 132,
    request: {
      method: 'POST',
      url: `${origin}/api/v1/fulfillment/orders/ord_8812/labels`,
      headers: [
        { name: 'Authorization', value: `Bearer ${jwt}` },
        { name: 'Content-Type', value: 'application/json' },
      ],
      postData: {
        mimeType: 'application/json',
        text: JSON.stringify({
          carrier: 'DHL',
          serviceLevel: 'EXPRESS',
          warehouseId: 'wh_eu_09',
        }),
      },
    },
    response: {
      status: 201,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          labelId: 'lbl_77412',
          trackingNumber: 'DHL992817263DE',
        }),
      },
    },
  });

  entries.push({
    startedDateTime: new Date(baseTs + 10900).toISOString(),
    time: 86,
    request: {
      method: 'PUT',
      url: `${origin}/api/v1/fulfillment/orders/ord_8812/tracking`,
      headers: [
        { name: 'Authorization', value: `Bearer ${jwt}` },
        { name: 'Content-Type', value: 'application/json' },
      ],
      postData: {
        mimeType: 'application/json',
        text: JSON.stringify({
          trackingNumber: 'DHL992817263DE',
          dispatched: true,
        }),
      },
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        mimeType: 'application/json',
        text: JSON.stringify({
          orderId: 'ord_8812',
          status: 'SHIPPED',
          trackingNumber: 'DHL992817263DE',
        }),
      },
    },
  });

  addNoiseEntries(entries, origin, baseTs + 11500, 35);
  return {
    log: {
      version: '1.2',
      creator: { name: 'har2flow-sample-generator', version: '0.1.0' },
      entries,
    },
  };
}

const root = path.resolve(import.meta.dirname, '..');
const examplesDir = path.join(root, 'examples');
const webSamplesDir = path.join(root, 'apps', 'web', 'src', 'samples');

fs.mkdirSync(examplesDir, { recursive: true });
fs.mkdirSync(webSamplesDir, { recursive: true });

const samples = [
  { key: 'erp-invoices', data: buildErpInvoicesHar() },
  { key: 'saas-admin', data: buildSaasAdminHar() },
  { key: 'ecommerce-fulfillment', data: buildEcommerceFulfillmentHar() },
];

for (const sample of samples) {
  const json = JSON.stringify(sample.data, null, 2);
  fs.writeFileSync(path.join(examplesDir, `${sample.key}.har`), `${json}\n`, 'utf8');
  fs.writeFileSync(path.join(webSamplesDir, `${sample.key}.json`), `${json}\n`, 'utf8');
  console.log(`Generated ${sample.key}: ${sample.data.log.entries.length} entries`);
}
