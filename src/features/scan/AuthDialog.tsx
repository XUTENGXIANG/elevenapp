import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import { Dialog } from '../../components/ui/dialog'
import { Input } from '../../components/ui/input'
import { sendLoginCode, verifyLoginCode, type SessionUser } from './scan-api'

interface Pending {
  phone: string
  verificationId: string
  isExistingUser: boolean
}

/**
 * 手机验证码登录。
 *
 * 发码与校验严格分成两个动作：点「获取验证码」才发码，点「登录」只提交当前验证码。
 * 混在一起会让用户在输错时被重复发码、消耗短信额度。
 */
export function AuthDialog({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean
  onClose: () => void
  onSuccess: (user: SessionUser) => void
}) {
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [pending, setPending] = useState<Pending | null>(null)
  const [sending, setSending] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [phoneError, setPhoneError] = useState('')
  const [error, setError] = useState('')
  const [countdown, setCountdown] = useState(0)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    if (countdown <= 0) return
    timerRef.current = window.setTimeout(() => setCountdown((value) => value - 1), 1000)
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [countdown])

  useEffect(() => {
    if (!open) {
      setCode('')
      setError('')
      setPhoneError('')
    }
  }, [open])

  async function requestCode() {
    if (!/^1\d{10}$/.test(phone)) {
      setPhoneError('请输入正确的 11 位手机号')
      return
    }
    setPhoneError('')
    setError('')
    setSending(true)
    try {
      const data = await sendLoginCode(phone)
      setPending({
        phone,
        verificationId: data.verificationId,
        isExistingUser: data.isExistingUser,
      })
      setCountdown(60)
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证码发送失败')
    } finally {
      setSending(false)
    }
  }

  async function submit() {
    if (!pending || pending.phone !== phone) {
      setError('请先获取当前手机号的验证码')
      return
    }
    if (!code.trim()) {
      setError('请输入收到的验证码')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const session = await verifyLoginCode({
        phone: pending.phone,
        verificationId: pending.verificationId,
        isExistingUser: pending.isExistingUser,
        token: code.trim(),
      })
      const user = session?.user
      if (!user) throw new Error('登录未完成，请重试')
      setPending(null)
      setCode('')
      setPhone('')
      onSuccess({ id: user.id, name: user.name, avatarUrl: user.avatarUrl })
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="登录 ElevenApp"
      description="手写笔记会加密存放在你的账号下，换设备登录即可看到同一份内容。"
      footer={
        <>
          <Button size="sm" variant="outline" onClick={onClose}>
            稍后再说
          </Button>
          <Button size="sm" onClick={() => void submit()} disabled={submitting || !pending}>
            {submitting ? '登录中…' : '登录'}
          </Button>
        </>
      }
    >
      <div className="space-y-2.5">
        <div>
          <label className="mb-1 block text-[11px] text-zinc-400" htmlFor="login-phone">
            手机号
          </label>
          <div className="flex gap-2">
            <Input
              id="login-phone"
              value={phone}
              inputMode="numeric"
              maxLength={11}
              placeholder="11 位手机号"
              onChange={(event) => {
                setPhone(event.target.value.replace(/\D/g, '').slice(0, 11))
                setPhoneError('')
                setError('')
              }}
              autoFocus
            />
            <Button
              size="sm"
              variant="outline"
              className="h-8 shrink-0 px-3"
              disabled={sending || countdown > 0}
              onClick={() => void requestCode()}
            >
              {countdown > 0 ? `${countdown}s 后重发` : sending ? '发送中…' : '获取验证码'}
            </Button>
          </div>
          {phoneError && <p className="mt-1 text-[11px] text-danger">{phoneError}</p>}
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400" htmlFor="login-code">
            验证码
          </label>
          <Input
            id="login-code"
            value={code}
            inputMode="numeric"
            maxLength={6}
            placeholder="6 位数字"
            onChange={(event) => {
              setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
              setError('')
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submit()
            }}
          />
        </div>

        {error && (
          <p className="rounded-xl bg-danger/10 px-2.5 py-1.5 text-[11px] leading-4 text-danger">
            {error}
          </p>
        )}

        {/* 发送成功必须给可见反馈：只靠按钮上的倒计时，视线不在按钮上就看不出到底发没发 */}
        {pending && !error && (
          <p className="rounded-xl bg-brand/10 px-2.5 py-1.5 text-[11px] leading-4 text-brand-hover">
            验证码已发送至 {maskPhone(pending.phone)}，5 分钟内有效。
            {countdown === 0 ? '没收到可以重新获取。' : '没收到请检查是否被手机管家拦截。'}
          </p>
        )}

        <p className="text-[11px] leading-4 text-zinc-500">
          新号码会自动注册，无需单独设置密码。
        </p>
      </div>
    </Dialog>
  )
}

/** 138****8000：让对方确认号码没错，又不把完整号码留在界面上 */
function maskPhone(phone: string): string {
  if (phone.length !== 11) return phone
  return `${phone.slice(0, 3)}****${phone.slice(7)}`
}
