/**
 * Known newsletter platform domains — high-confidence heuristic signal.
 * ~50 domains covering major ESPs and newsletter platforms.
 */

export interface NewsletterPlatform {
  domain: string;
  name: string;
}

export const NEWSLETTER_DOMAINS: NewsletterPlatform[] = [
  // Major ESPs
  { domain: 'mailchimp.com', name: 'Mailchimp' },
  { domain: 'list-manage.com', name: 'Mailchimp' },
  { domain: 'mcusercontent.com', name: 'Mailchimp' },
  { domain: 'klaviyo.com', name: 'Klaviyo' },
  { domain: 'sendgrid.net', name: 'SendGrid' },
  { domain: 'sendgrid.com', name: 'SendGrid' },
  { domain: 'constantcontact.com', name: 'Constant Contact' },
  { domain: 'campaignmonitor.com', name: 'Campaign Monitor' },
  { domain: 'cmail19.com', name: 'Campaign Monitor' },
  { domain: 'cmail20.com', name: 'Campaign Monitor' },
  { domain: 'activecampaign.com', name: 'ActiveCampaign' },
  { domain: 'aweber.com', name: 'AWeber' },
  { domain: 'getdrip.com', name: 'Drip' },
  { domain: 'mailerlite.com', name: 'MailerLite' },
  { domain: 'sendinblue.com', name: 'Brevo (Sendinblue)' },
  { domain: 'brevo.com', name: 'Brevo' },
  { domain: 'hubspot.com', name: 'HubSpot' },
  { domain: 'hubspotemail.net', name: 'HubSpot' },
  { domain: 'getresponse.com', name: 'GetResponse' },
  { domain: 'moosend.com', name: 'Moosend' },
  { domain: 'benchmarkemail.com', name: 'Benchmark' },
  { domain: 'omnisend.com', name: 'Omnisend' },
  { domain: 'mailjet.com', name: 'Mailjet' },
  { domain: 'postmarkapp.com', name: 'Postmark' },
  { domain: 'convertkit.com', name: 'ConvertKit' },
  { domain: 'ck.page', name: 'ConvertKit' },
  { domain: 'kit.com', name: 'Kit (ConvertKit)' },

  // Newsletter platforms
  { domain: 'substack.com', name: 'Substack' },
  { domain: 'substackcdn.com', name: 'Substack' },
  { domain: 'beehiiv.com', name: 'Beehiiv' },
  { domain: 'ghost.io', name: 'Ghost' },
  { domain: 'ghost.org', name: 'Ghost' },
  { domain: 'buttondown.email', name: 'Buttondown' },
  { domain: 'revue.email', name: 'Revue' },
  { domain: 'tinyletter.com', name: 'TinyLetter' },
  { domain: 'medium.com', name: 'Medium' },
  { domain: 'every.to', name: 'Every' },
  { domain: 'letterhead.email', name: 'Letterhead' },

  // Marketing automation
  { domain: 'marketo.com', name: 'Marketo' },
  { domain: 'mktomail.com', name: 'Marketo' },
  { domain: 'pardot.com', name: 'Pardot' },
  { domain: 'salesforce.com', name: 'Salesforce' },
  { domain: 'eloqua.com', name: 'Oracle Eloqua' },
  { domain: 'infusionmail.com', name: 'Keap (Infusionsoft)' },
  { domain: 'intercom-mail.com', name: 'Intercom' },
  { domain: 'customer.io', name: 'Customer.io' },
  { domain: 'iterable.com', name: 'Iterable' },

  // E-commerce / transactional that also send promos
  { domain: 'shopify.com', name: 'Shopify' },
  { domain: 'shopifyemail.com', name: 'Shopify' },
  { domain: 'bigcommerce.com', name: 'BigCommerce' },
  { domain: 'squarespace.com', name: 'Squarespace' },

  // Regional ESPs (Europe, Asia, Latin America)
  { domain: 'mailup.com', name: 'MailUp' },
  { domain: 'mailup.it', name: 'MailUp' },
  { domain: 'sendy.co', name: 'Sendy' },
  { domain: 'acumbamail.com', name: 'Acumbamail' },
  { domain: 'mailrelay.com', name: 'Mailrelay' },
  { domain: 'doppler.com', name: 'Doppler' },
  { domain: 'e-goi.com', name: 'E-goi' },
  { domain: 'rdstation.com.br', name: 'RD Station' },
  { domain: 'leads2b.com', name: 'Leads2B' },

  // Indie newsletter platforms
  { domain: 'lede.email', name: 'Lede' },
  { domain: 'paragraph.xyz', name: 'Paragraph' },
  { domain: 'typeshare.co', name: 'Typeshare' },
  { domain: 'paved.com', name: 'Paved' },
  { domain: 'emailoctopus.com', name: 'EmailOctopus' },
  { domain: 'sender.net', name: 'Sender' },
  { domain: 'loops.so', name: 'Loops' },

  // Amazon/Cloud ESPs
  { domain: 'amazonses.com', name: 'Amazon SES' },
  { domain: 'awsapps.com', name: 'AWS' },
  { domain: 'mandrillapp.com', name: 'Mandrill' },
  { domain: 'sparkpostmail.com', name: 'SparkPost' },

  // Notifications platforms
  { domain: 'notification.ninja', name: 'Ninja' },
  { domain: 'onesignal.com', name: 'OneSignal' },
  { domain: 'pushwoosh.com', name: 'Pushwoosh' },
  { domain: 'airship.com', name: 'Airship' },

  // Link tracking / redirect domains (common for newsletters)
  { domain: 'click.email', name: 'Email Tracker' },
  { domain: 'links.email', name: 'Email Tracker' },
  { domain: 'go.email', name: 'Email Tracker' },
  { domain: 'track.email', name: 'Email Tracker' },
  { domain: 'url.email', name: 'Email Tracker' },
];

/**
 * Check if a domain matches a known newsletter platform.
 * Handles subdomains (e.g., mail.substack.com matches substack.com).
 */
export function matchNewsletterDomain(domain: string): NewsletterPlatform | null {
  const normalized = domain.toLowerCase().trim();

  for (const platform of NEWSLETTER_DOMAINS) {
    if (normalized === platform.domain || normalized.endsWith(`.${platform.domain}`)) {
      return platform;
    }
  }

  return null;
}
