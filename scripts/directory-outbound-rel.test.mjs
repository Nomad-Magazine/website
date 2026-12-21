import { describe, expect, test } from 'bun:test'
import {
  DIRECTORY_OUTBOUND_SPONSORED,
  DIRECTORY_OUTBOUND_UGC,
  directoryOutboundRel,
  isDirectoryAffiliateUrl,
} from '../src/utils/directory-outbound-rel.ts'

const LIVE_AFFILIATES = [
  'https://go.nordvpn.net/aff_c?offer_id=15&aff_id=131417&url_id=902',
  'https://go.saily.site/aff_c?offer_id=101&aff_id=10610',
  'https://thestape.com/?aff=nomadmagazine',
  'https://kleos.io/?aff=nomadmagazine',
  'https://soventure.pxf.io/QYYg2A',
  'https://go.nordpass.io/aff_c?offer_id=488&aff_id=131417',
  'https://www.nomadcruise.com/?ref=7432&utm_source=aff',
]

const UGC_LISTING_URLS = [
  'https://www.aumara.me/en/workation?utm_source=nomad_magazine&utm_medium=referral&utm_campaign=directory',
  'https://www.hoppin.life/hoppinhouse/coliving?utm_source=nomad_magazine&utm_medium=referral&utm_campaign=directory',
  'https://indepai.app/tools?utm_source=nomadmagazine&utm_medium=referral&utm_campaign=directory-2026',
  'https://www.internations.org/?utm_source=partners&utm_medium=cpc&utm_content=directory&utm_campaign=nomad',
  'https://www.simbank.com/?utm_source=nomadmagazine&utm_medium=directory&utm_campaign=ESIM2026',
  'https://wanderwellclub.mykajabi.com/offers/Nrik4bSB/checkout?coupon_code=NOMADMAGAZINE',
  'https://nomadmap.io/',
  'https://example.com/',
]

describe('isDirectoryAffiliateUrl', () => {
  test('detects live partner affiliate URLs and NordPass', () => {
    for (const url of LIVE_AFFILIATES) {
      expect(isDirectoryAffiliateUrl(url)).toBe(true)
    }
  })

  test('does not treat utm_/coupon_code listing URLs as affiliate', () => {
    for (const url of UGC_LISTING_URLS) {
      expect(isDirectoryAffiliateUrl(url)).toBe(false)
    }
  })

  test('detects common affiliate network hosts and aff query params', () => {
    expect(isDirectoryAffiliateUrl('https://brand.sjv.io/abc123')).toBe(true)
    expect(isDirectoryAffiliateUrl('https://track.ojrq.net/c/123/456')).toBe(true)
    expect(isDirectoryAffiliateUrl('https://partner.7eer.net/c/1/2')).toBe(true)
    expect(isDirectoryAffiliateUrl('https://www.awin1.com/cread.php?awinmid=1')).toBe(true)
    expect(isDirectoryAffiliateUrl('https://www.shareasale.com/r.cfm?b=1')).toBe(true)
    expect(isDirectoryAffiliateUrl('https://example.com/?affiliate_id=99')).toBe(true)
    expect(isDirectoryAffiliateUrl('https://example.com/path/aff_c?x=1')).toBe(true)
  })

  test('Stape/Kleos hosts without affiliate query params stay non-affiliate', () => {
    expect(isDirectoryAffiliateUrl('https://thestape.com/')).toBe(false)
    expect(isDirectoryAffiliateUrl('https://kleos.io/')).toBe(false)
    // Generic aff= still counts (conservative); partner list only requires aff=nomadmagazine
    expect(isDirectoryAffiliateUrl('https://kleos.io/?aff=other')).toBe(true)
  })

  test('malformed and empty URLs are safe and false', () => {
    expect(isDirectoryAffiliateUrl('')).toBe(false)
    expect(isDirectoryAffiliateUrl('   ')).toBe(false)
    expect(isDirectoryAffiliateUrl(null)).toBe(false)
    expect(isDirectoryAffiliateUrl(undefined)).toBe(false)
    expect(isDirectoryAffiliateUrl('not a url')).toBe(false)
    expect(isDirectoryAffiliateUrl('/relative/path')).toBe(false)
  })
})

describe('directoryOutboundRel', () => {
  test('live affiliates and NordPass get sponsored rel', () => {
    for (const url of LIVE_AFFILIATES) {
      expect(directoryOutboundRel(url)).toBe(DIRECTORY_OUTBOUND_SPONSORED)
    }
  })

  test('NomadCruise partner affiliate URL gets sponsored rel', () => {
    expect(directoryOutboundRel('https://www.nomadcruise.com/?ref=7432&utm_source=aff')).toBe(
      'sponsored noopener noreferrer',
    )
  })

  test('ordinary listing URLs get ugc rel', () => {
    for (const url of UGC_LISTING_URLS) {
      expect(directoryOutboundRel(url)).toBe(DIRECTORY_OUTBOUND_UGC)
    }
  })

  test('sponsoredListing forces sponsored even for ordinary URLs', () => {
    expect(directoryOutboundRel('https://example.com/', { sponsoredListing: true })).toBe(
      DIRECTORY_OUTBOUND_SPONSORED,
    )
    expect(directoryOutboundRel('https://nomadmap.io/', { sponsoredListing: true })).toBe(
      DIRECTORY_OUTBOUND_SPONSORED,
    )
  })

  test('sponsoredListing false leaves ugc for ordinary URLs', () => {
    expect(directoryOutboundRel('https://example.com/', { sponsoredListing: false })).toBe(
      DIRECTORY_OUTBOUND_UGC,
    )
  })

  test('malformed URLs return ugc without throwing', () => {
    expect(directoryOutboundRel('')).toBe(DIRECTORY_OUTBOUND_UGC)
    expect(directoryOutboundRel(null)).toBe(DIRECTORY_OUTBOUND_UGC)
    expect(directoryOutboundRel('not a url')).toBe(DIRECTORY_OUTBOUND_UGC)
  })
})
