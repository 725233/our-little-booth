/**
 * Messaging/social apps open links in their own embedded browser. Those often
 * block the camera, and their storage is separate from Safari/Chrome — so a
 * booth joined there looks like a different person in the real browser.
 */
const IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|Line\/|KAKAOTALK|NAVER\(inapp|Snapchat|TikTok|musical_ly|Bytedance|Twitter|LinkedInApp|MicroMessenger|WhatsApp|Pinterest|; wv\)/i;

export function isInAppBrowser(userAgent: string): boolean {
  return IN_APP.test(userAgent);
}
