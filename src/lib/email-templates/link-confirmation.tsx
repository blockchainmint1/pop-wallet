import * as React from 'react'
import {
  BrandShell,
  BrandHeading,
  BrandBody,
  BrandCode,
  BrandMuted,
} from './_brand'

interface LinkConfirmationEmailProps {
  code: string
  minutes: number
}

/** Sent when a member signs in with Honest Money and their email already has a CryptoPOP account. */
export const LinkConfirmationEmail = ({ code, minutes }: LinkConfirmationEmailProps) => (
  <BrandShell preview="Your CryptoPOP confirmation code">
    <BrandHeading>Confirm it's your account</BrandHeading>
    <BrandBody>
      Someone just signed in to CryptoPOP with an Honest Money membership that
      uses this email. Enter this code in CryptoPOP to join your existing
      CryptoPOP account to that membership.
    </BrandBody>
    <BrandCode>{code}</BrandCode>
    <BrandMuted>
      The code works for {minutes} minutes. Enter it only on the CryptoPOP page
      that asked for it, and never share it with anyone. If this wasn't you,
      ignore this email and nothing will change.
    </BrandMuted>
  </BrandShell>
)

export default LinkConfirmationEmail
