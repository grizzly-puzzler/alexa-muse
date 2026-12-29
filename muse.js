import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export class MuseAdapter {
  async answer(question, call_context, contact_permissions, signal) {
    throw new Error('Adapter must implement answer')
  }
}

export class MockMuseAdapter extends MuseAdapter {
  constructor(delay = 450) {
    super()
    this.delay = delay
  }
  async answer(question, context, permissions, signal) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, this.delay)
      signal.addEventListener('abort', () => {
        clearTimeout(timer)
        reject(signal.reason)
      }, {once:true})
    })
    if (/earlier|move|reschedule|change/i.test(question))
      return 'I can check with Devansh about moving the meeting. Please keep the original time until he confirms.'
    return 'I’ll ask Devansh to confirm that detail and get back to you after the call.'
  }
}

export class GadgetMuseAdapter extends MuseAdapter {
  async answer(question, context, permissions, signal) {
    if (process.env.GADGET_PAIRED !== 'true' || process.env.GADGET_ALLOW_ARGV !== 'true') throw new Error('Unpaired')
    // Confirm the positional message and plain stdout contract on the paired SDK.
    const payload = JSON.stringify({question})
    const {stdout} = await promisify(execFile)(process.env.MUSEGADGET_BIN || 'musegadget',
      ['send-user-msg','--wait',payload], {signal, windowsHide:true, maxBuffer:16384})
    return stdout.trim()
  }
}

export async function ask_muse(question, call_context, contact_permissions, timeout_seconds,
                               adapter = configuredAdapter()) {
  const controller = new AbortController()
  let timer
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('timeout'))
        controller.abort()
      }, timeout_seconds * 1000)
    })
    const answer = await Promise.race([
      adapter.answer(question, call_context, contact_permissions, controller.signal), deadline
    ])
    if (typeof answer !== 'string' || !answer.trim() || answer.length > 2000)
      throw new Error('Invalid answer')
    return {answer:answer.trim()}
  } catch (error) {
    return {reason:controller.signal.aborted ? 'timeout' : 'unavailable'}
  } finally {
    clearTimeout(timer)
  }
}

export function configuredAdapter() {
  switch (process.env.MUSE_ADAPTER || 'mock') {
    case 'mock': return new MockMuseAdapter()
    case 'gadget': return new GadgetMuseAdapter()
    default: throw new Error('Unknown MUSE_ADAPTER')
  }
}
