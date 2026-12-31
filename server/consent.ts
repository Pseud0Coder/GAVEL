import type { ConsentRecord } from '../src/types';
import { firmUsesAi } from './ai';
import type { Firm } from './firms';

/** Change this whenever the wording below changes: each file records the version its client saw. */
export const CONSENT_VERSION = '2027-01';

export function consentNotice(firm: Firm) {
  const name = firm.profile.firmName;
  const contact = firm.profile.emergencyPhone ? ` on ${firm.profile.emergencyPhone}` : '';
  return {
    version: CONSENT_VERSION,
    aiOffered: firmUsesAi(firm),
    store: `I agree that ${name} may keep my name, contact details and what I tell them here, to check for conflicts of interest and to respond to my enquiry.`,
    ai:
      firm.aiMode === 'full'
        ? 'I also agree that an AI service outside the firm may process what I write, including names and contact details, to ask follow-up questions and summarise my enquiry.'
        : 'I also agree that an AI service outside the firm may process what I write, to ask follow-up questions and summarise my enquiry. My phone, email and known names are masked first, but other details in my account may be shared.',
    more: `The second choice is optional: without it you get fixed questions and no AI. To see, correct or delete your information, or to withdraw your agreement, contact ${name}${contact}. You may also complain to the Data Protection Board of India. Sending an enquiry does not make you a client of the firm.`,
  };
}

export const consentRecord = (firm: Firm, ai: boolean): ConsentRecord => ({
  at: new Date().toISOString(),
  version: CONSENT_VERSION,
  ai: ai && firmUsesAi(firm),
});
