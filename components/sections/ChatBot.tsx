'use client'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import {
  Send,
  X,
  User,
  Bot,
  Sparkles,
  MessageSquare,
  RotateCcw,
  Phone,
  PhoneOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  AudioLines,
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'

interface Message {
  id: number
  text: string
  sender: 'user' | 'bot'
}

interface ChatApiResponse {
  text?: unknown
  reply?: unknown
}

type VoiceStatus =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'muted'
  | 'unavailable'
  | 'error'

type VoiceLang = 'en-US' | 'ur-PK'

interface SpeechRecognitionAlternativeLike {
  transcript: string
  confidence: number
}

interface SpeechRecognitionResultLike {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAlternativeLike
}

interface SpeechRecognitionResultListLike {
  length: number
  [index: number]: SpeechRecognitionResultLike
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number
  results: SpeechRecognitionResultListLike
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string
  message?: string
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean
  interimResults: boolean
  lang: string
  maxAlternatives: number
  start: () => void
  stop: () => void
  abort: () => void
  onstart: ((ev: Event) => void) | null
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null
  onend: ((ev: Event) => void) | null
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

const FALLBACK_REPLY =
  "Sorry, I couldn't process your request right now. Please reach out via email or LinkedIn!"

function extractChatReply(data: unknown): string {
  if (data && typeof data === 'object') {
    const { text, reply } = data as ChatApiResponse
    if (typeof text === 'string' && text.trim()) {
      return text.trim()
    }
    if (typeof reply === 'string' && reply.trim()) {
      return reply.trim()
    }
  }
  return FALLBACK_REPLY
}

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null
}

function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  )
}

function formatTextForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~#>]+/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

const quickPrompts = [
  "🚀 What are your top projects?",
  "⚡ What is your primary tech stack?",
  "💼 How can I hire or contact you?",
]

export default function ChatBot() {
  const [isOpen, setIsOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([
    { 
      id: 1, 
      text: "Salam! I'm Tauqeer's AI Assistant. Ask me anything about his projects, skills, or experience (English ya Roman Urdu mein)!", 
      sender: 'bot' 
    }
  ])
  const [inputValue, setInputValue] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isCallActive, setIsCallActive] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [isSpeakerOn, setIsSpeakerOn] = useState(true)
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle')
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null)
  const [liveTranscript, setLiveTranscript] = useState('')
  const [voiceLang, setVoiceLang] = useState<VoiceLang>('en-US')
  const [speechInputAvailable, setSpeechInputAvailable] = useState(true)
  const [speechOutputAvailable, setSpeechOutputAvailable] = useState(true)

  const scrollRef = useRef<HTMLDivElement>(null)
  const requestIdRef = useRef(0)
  const nextMessageIdRef = useRef(2)

  // Mutable refs prevent stale closures across async Web Speech API callbacks.
  const isCallActiveRef = useRef(false)
  const isMutedRef = useRef(false)
  const isSpeakerOnRef = useRef(true)
  const isLoadingRef = useRef(false)
  const isSpeakingRef = useRef(false)
  const hasFatalVoiceErrorRef = useRef(false)
  const voiceLangRef = useRef<VoiceLang>('en-US')
  const callSessionRef = useRef(0)
  const utteranceIdRef = useRef(0)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sendQueryRef = useRef<(queryText: string, callSession?: number) => Promise<void>>(
    async () => {}
  )

  useEffect(() => {
    setSpeechInputAvailable(getSpeechRecognitionConstructor() !== null)
    setSpeechOutputAvailable(isSpeechSynthesisSupported())
  }, [])

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, isOpen, isLoading, isCallActive, liveTranscript])

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
  }, [])

  const stopRecognition = useCallback(() => {
    clearRestartTimer()
    const recognition = recognitionRef.current
    if (recognition) {
      recognition.onstart = null
      recognition.onresult = null
      recognition.onerror = null
      recognition.onend = null
      recognitionRef.current = null
      try {
        recognition.abort()
      } catch {
        // Ignore abort errors on already-stopped recognition instances.
      }
    }
  }, [clearRestartTimer])

  const stopSpeaking = useCallback(() => {
    utteranceIdRef.current += 1
    isSpeakingRef.current = false
    utteranceRef.current = null
    if (isSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore browser speechSynthesis cancel errors.
      }
    }
  }, [])

  const startListening = useCallback(
    (sessionId: number) => {
      if (
        !isCallActiveRef.current ||
        isMutedRef.current ||
        isLoadingRef.current ||
        isSpeakingRef.current ||
        hasFatalVoiceErrorRef.current ||
        sessionId !== callSessionRef.current
      ) {
        return
      }

      const RecognitionCtor = getSpeechRecognitionConstructor()
      if (!RecognitionCtor) {
        setSpeechInputAvailable(false)
        setVoiceStatus('unavailable')
        setVoiceNotice(
          'Voice input is not supported in this browser. You can continue using text chat below.'
        )
        return
      }

      stopSpeaking()
      stopRecognition()

      let recognition: SpeechRecognitionLike
      try {
        recognition = new RecognitionCtor()
      } catch {
        hasFatalVoiceErrorRef.current = true
        setVoiceStatus('unavailable')
        setVoiceNotice('Could not initialize browser speech recognition. Use text chat below.')
        return
      }

      recognition.continuous = false
      recognition.interimResults = true
      recognition.lang = voiceLangRef.current
      recognition.maxAlternatives = 1

      let submittedTurn = false
      recognitionRef.current = recognition

      recognition.onstart = () => {
        if (sessionId !== callSessionRef.current || !isCallActiveRef.current) return
        setVoiceStatus('listening')
        setVoiceNotice(prev =>
          prev && prev.startsWith('Voice output') ? prev : null
        )
      }

      recognition.onresult = (event) => {
        if (sessionId !== callSessionRef.current || !isCallActiveRef.current) return

        let interim = ''
        let finalText = ''
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i]
          const chunk = result[0]?.transcript ?? ''
          if (result.isFinal) {
            finalText += chunk
          } else {
            interim += chunk
          }
        }

        const trimmedFinal = finalText.trim()
        if (trimmedFinal && !submittedTurn) {
          submittedTurn = true
          setLiveTranscript('')
          try {
            recognition.stop()
          } catch {
            // Ignore stop error if already stopping.
          }
          void sendQueryRef.current(trimmedFinal, sessionId)
        } else if (interim.trim()) {
          setLiveTranscript(interim.trim())
        }
      }

      recognition.onerror = (event) => {
        if (sessionId !== callSessionRef.current || !isCallActiveRef.current) return

        const errorCode = event.error
        if (errorCode === 'aborted') {
          return
        }

        if (errorCode === 'no-speech') {
          setLiveTranscript('')
          return
        }

        hasFatalVoiceErrorRef.current = true
        setLiveTranscript('')

        if (errorCode === 'not-allowed' || errorCode === 'service-not-allowed') {
          setVoiceStatus('error')
          setVoiceNotice(
            'Microphone permission denied. Allow mic access in browser settings or use text chat below.'
          )
        } else if (errorCode === 'audio-capture') {
          setVoiceStatus('error')
          setVoiceNotice(
            'No microphone detected. Check your audio input device or use text chat below.'
          )
        } else {
          setVoiceStatus('error')
          setVoiceNotice(
            'Voice recognition hit a browser error. Unmute to retry or continue with text chat.'
          )
        }
      }

      recognition.onend = () => {
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null
        }
        setLiveTranscript('')

        if (
          sessionId === callSessionRef.current &&
          isCallActiveRef.current &&
          !isMutedRef.current &&
          !isLoadingRef.current &&
          !isSpeakingRef.current &&
          !hasFatalVoiceErrorRef.current &&
          !submittedTurn
        ) {
          clearRestartTimer()
          restartTimerRef.current = setTimeout(() => {
            startListening(sessionId)
          }, 250)
        }
      }

      try {
        recognition.start()
      } catch {
        if (sessionId === callSessionRef.current) {
          hasFatalVoiceErrorRef.current = true
          setVoiceStatus('error')
          setVoiceNotice('Could not start microphone listener. Click unmute to try again.')
        }
      }
    },
    [clearRestartTimer, stopRecognition, stopSpeaking]
  )

  const resumeAfterSpeech = useCallback(
    (sessionId: number) => {
      if (sessionId !== callSessionRef.current || !isCallActiveRef.current) return
      if (isMutedRef.current) {
        setVoiceStatus('muted')
        return
      }
      if (hasFatalVoiceErrorRef.current) {
        setVoiceStatus('error')
        return
      }
      if (!getSpeechRecognitionConstructor()) {
        setVoiceStatus('unavailable')
        return
      }
      startListening(sessionId)
    },
    [startListening]
  )

  const speakText = useCallback(
    (rawText: string, sessionId: number) => {
      if (
        sessionId !== callSessionRef.current ||
        !isCallActiveRef.current ||
        !isSpeakerOnRef.current
      ) {
        resumeAfterSpeech(sessionId)
        return
      }

      if (!isSpeechSynthesisSupported()) {
        setSpeechOutputAvailable(false)
        setVoiceNotice('Voice output (speechSynthesis) is unavailable in this browser.')
        resumeAfterSpeech(sessionId)
        return
      }

      const spokenText = formatTextForSpeech(rawText)
      if (!spokenText) {
        resumeAfterSpeech(sessionId)
        return
      }

      stopRecognition()
      stopSpeaking()

      const currentUtteranceId = ++utteranceIdRef.current
      const utterance = new SpeechSynthesisUtterance(spokenText)
      const langPrefix = voiceLangRef.current.split('-')[0].toLowerCase()
      const voices = window.speechSynthesis.getVoices()
      const preferredVoice =
        voices.find(v => v.lang.toLowerCase().startsWith(langPrefix) && v.localService) ??
        voices.find(v => v.lang.toLowerCase().startsWith(langPrefix))

      if (preferredVoice) {
        utterance.voice = preferredVoice
      }
      utterance.lang = voiceLangRef.current
      utterance.rate = 1
      utterance.pitch = 1

      isSpeakingRef.current = true
      utteranceRef.current = utterance
      setVoiceStatus('speaking')

      const handleFinish = () => {
        if (currentUtteranceId !== utteranceIdRef.current) return
        isSpeakingRef.current = false
        utteranceRef.current = null
        resumeAfterSpeech(sessionId)
      }

      utterance.onend = handleFinish
      utterance.onerror = handleFinish

      try {
        window.speechSynthesis.speak(utterance)
      } catch {
        handleFinish()
      }
    },
    [resumeAfterSpeech, stopRecognition, stopSpeaking]
  )

  const endCall = useCallback(() => {
    callSessionRef.current += 1
    isCallActiveRef.current = false
    isMutedRef.current = false
    hasFatalVoiceErrorRef.current = false
    stopRecognition()
    stopSpeaking()
    setIsCallActive(false)
    setIsMuted(false)
    setLiveTranscript('')
    setVoiceNotice(null)
    setVoiceStatus('idle')
  }, [stopRecognition, stopSpeaking])

  const startCall = useCallback(() => {
    const nextSession = ++callSessionRef.current
    const hasRecognition = getSpeechRecognitionConstructor() !== null
    const hasSynthesis = isSpeechSynthesisSupported()

    setSpeechInputAvailable(hasRecognition)
    setSpeechOutputAvailable(hasSynthesis)

    isCallActiveRef.current = true
    isMutedRef.current = false
    hasFatalVoiceErrorRef.current = false

    setIsOpen(true)
    setIsCallActive(true)
    setIsMuted(false)
    setLiveTranscript('')

    if (!hasRecognition && !hasSynthesis) {
      setVoiceStatus('unavailable')
      setVoiceNotice(
        'Voice input and audio output are not supported in this browser. Text chat remains fully available.'
      )
      return
    }

    if (!hasRecognition) {
      setVoiceStatus('unavailable')
      setVoiceNotice(
        hasSynthesis
          ? 'Voice input is unavailable in this browser. Type below and replies can still be spoken.'
          : 'Voice input is unavailable in this browser. You can continue with text chat.'
      )
      return
    }

    if (!hasSynthesis) {
      setVoiceNotice('Voice output is unavailable in this browser; replies will appear as text.')
    } else {
      setVoiceNotice(null)
    }

    if (isLoadingRef.current) {
      setVoiceStatus('thinking')
      return
    }

    startListening(nextSession)
  }, [startListening])

  const toggleMute = useCallback(() => {
    if (!isCallActiveRef.current) return
    if (!getSpeechRecognitionConstructor()) {
      setSpeechInputAvailable(false)
      setVoiceStatus('unavailable')
      return
    }

    const nextMuted = !isMutedRef.current
    isMutedRef.current = nextMuted
    setIsMuted(nextMuted)

    if (nextMuted) {
      stopRecognition()
      setLiveTranscript('')
      if (!isLoadingRef.current && !isSpeakingRef.current) {
        setVoiceStatus('muted')
      }
    } else {
      hasFatalVoiceErrorRef.current = false
      setVoiceNotice(null)
      if (isSpeakingRef.current) {
        stopSpeaking()
      }
      if (!isLoadingRef.current) {
        startListening(callSessionRef.current)
      }
    }
  }, [startListening, stopRecognition, stopSpeaking])

  const toggleSpeaker = useCallback(() => {
    const nextSpeaker = !isSpeakerOnRef.current
    isSpeakerOnRef.current = nextSpeaker
    setIsSpeakerOn(nextSpeaker)

    if (!nextSpeaker && isSpeakingRef.current) {
      stopSpeaking()
      if (isCallActiveRef.current) {
        resumeAfterSpeech(callSessionRef.current)
      }
    }
  }, [resumeAfterSpeech, stopSpeaking])

  const handleVoiceLangChange = useCallback(
    (nextLang: VoiceLang) => {
      if (voiceLangRef.current === nextLang) return
      voiceLangRef.current = nextLang
      setVoiceLang(nextLang)

      if (isCallActiveRef.current && !isMutedRef.current && !isLoadingRef.current && !isSpeakingRef.current) {
        hasFatalVoiceErrorRef.current = false
        startListening(callSessionRef.current)
      }
    },
    [startListening]
  )

  useEffect(() => {
    return () => {
      callSessionRef.current += 1
      isCallActiveRef.current = false
      stopRecognition()
      stopSpeaking()
    }
  }, [stopRecognition, stopSpeaking])

  const sendQuery = async (queryText: string, activeCallSession?: number) => {
    const trimmedQuery = queryText.trim()
    if (!trimmedQuery || isLoadingRef.current) return

    const requestId = ++requestIdRef.current
    const targetCallSession = activeCallSession ?? callSessionRef.current
    const newUserMessage: Message = {
      id: nextMessageIdRef.current++,
      text: trimmedQuery,
      sender: 'user'
    }

    isLoadingRef.current = true
    setMessages(prev => [...prev, newUserMessage])
    setInputValue('')
    setIsLoading(true)
    if (isCallActiveRef.current) {
      stopRecognition()
      setVoiceStatus('thinking')
    }

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query: trimmedQuery }),
      })

      if (!response.ok) {
        throw new Error("Failed to fetch response")
      }

      const data: unknown = await response.json()
      if (requestId !== requestIdRef.current) return

      const replyText = extractChatReply(data)
      const newBotMessage: Message = {
        id: nextMessageIdRef.current++,
        text: replyText,
        sender: 'bot'
      }

      setMessages(prev => [...prev, newBotMessage])

      if (isCallActiveRef.current && targetCallSession === callSessionRef.current) {
        isLoadingRef.current = false
        setIsLoading(false)
        speakText(replyText, targetCallSession)
        return
      }
    } catch {
      if (requestId !== requestIdRef.current) return

      const errorText =
        "I couldn't connect to my AI server right now. Feel free to contact Mohammad directly via touqeerchamp@gmail.com!"
      const errorMessage: Message = {
        id: nextMessageIdRef.current++,
        text: errorText,
        sender: 'bot'
      }
      setMessages(prev => [...prev, errorMessage])

      if (isCallActiveRef.current && targetCallSession === callSessionRef.current) {
        isLoadingRef.current = false
        setIsLoading(false)
        speakText(errorText, targetCallSession)
        return
      }
    } finally {
      if (requestId === requestIdRef.current) {
        isLoadingRef.current = false
        setIsLoading(false)
      }
    }
  }

  sendQueryRef.current = sendQuery

  const handleSendMessage = () => {
    void sendQuery(inputValue)
  }

  const handleResetChat = () => {
    requestIdRef.current += 1
    isLoadingRef.current = false
    setIsLoading(false)
    if (isCallActiveRef.current) {
      endCall()
    }
    setMessages([
      { 
        id: nextMessageIdRef.current++, 
        text: "Chat reset! How can I assist you with Tauqeer's portfolio today?", 
        sender: 'bot' 
      }
    ])
  }

  const handleCloseWidget = () => {
    if (isCallActiveRef.current) {
      endCall()
    }
    setIsOpen(false)
  }

  const voiceStatusLabel: Record<VoiceStatus, string> = {
    idle: 'Ready',
    listening: 'Listening...',
    thinking: 'Thinking...',
    speaking: 'Speaking...',
    muted: 'Mic Muted',
    unavailable: 'Voice Unavailable',
    error: 'Mic Paused',
  }

  return (
    <div className="fixed bottom-6 right-6 z-50">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.85, y: 30, transformOrigin: 'bottom right' }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.85, y: 30 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="absolute bottom-20 right-0 w-[calc(100vw-2rem)] sm:w-96 md:w-[400px] h-[520px] max-h-[80vh] bg-white/95 dark:bg-[#090314]/95 backdrop-blur-2xl border border-purple-200 dark:border-purple-500/30 rounded-3xl shadow-2xl shadow-purple-500/10 dark:shadow-[0_20px_60px_rgba(0,0,0,0.85),0_0_50px_rgba(147,51,234,0.2)] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="p-4 border-b border-purple-200/80 dark:border-purple-500/20 bg-gradient-to-r from-purple-100/50 dark:from-purple-950/40 via-white/80 dark:via-black/60 to-purple-100/50 dark:to-purple-950/40 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="relative">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-500 to-violet-700 p-[1.5px] shadow-sm">
                    <div className="w-full h-full rounded-xl bg-purple-50 dark:bg-[#0c041c] flex items-center justify-center text-purple-600 dark:text-purple-300">
                      <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-300" />
                    </div>
                  </div>
                  <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-[#090314]" />
                </div>
                <div>
                  <h3 className="font-semibold text-slate-900 dark:text-white text-sm tracking-tight flex items-center gap-1.5" style={{ fontFamily: 'var(--font-jetbrains)' }}>
                    <span>Tauqeer</span>
                    <span className="text-purple-600 dark:text-purple-400">AI</span>
                  </h3>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span>{isCallActive ? `Voice Call • ${voiceStatusLabel[voiceStatus]}` : 'Online • Roman Urdu & Eng'}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={isCallActive ? endCall : startCall}
                  title={isCallActive ? 'End voice call' : 'Start voice call'}
                  aria-label={isCallActive ? 'End voice call' : 'Start voice call'}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-all border ${
                    isCallActive
                      ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                      : 'bg-purple-100/80 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-500/30 hover:bg-purple-200/70 dark:hover:bg-purple-500/25'
                  }`}
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{isCallActive ? 'Live' : 'Call'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetChat}
                  title="Reset conversation"
                  className="p-2 text-slate-500 dark:text-slate-400 hover:text-purple-700 dark:hover:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-500/10 rounded-xl transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button 
                  type="button"
                  onClick={handleCloseWidget}
                  title="Close chat"
                  className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-purple-100 dark:hover:bg-purple-500/10 rounded-xl transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Voice Call View / Bar */}
            <AnimatePresence>
              {isCallActive && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden border-b border-purple-200/80 dark:border-purple-500/20 bg-gradient-to-b from-purple-100/70 via-purple-50/70 to-white/80 dark:from-purple-950/50 dark:via-[#120627]/80 dark:to-[#090314]/90"
                >
                  <div className="p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative flex items-center justify-center shrink-0">
                          {(voiceStatus === 'listening' || voiceStatus === 'speaking') && (
                            <span className="absolute inset-0 rounded-full bg-purple-500/30 dark:bg-purple-400/25 animate-ping" />
                          )}
                          <div
                            className={`relative w-10 h-10 rounded-full flex items-center justify-center border transition-colors ${
                              voiceStatus === 'listening'
                                ? 'bg-purple-600 text-white border-purple-400 shadow-md shadow-purple-500/30'
                                : voiceStatus === 'speaking'
                                  ? 'bg-violet-600 text-white border-violet-400 shadow-md shadow-violet-500/30'
                                  : voiceStatus === 'thinking'
                                    ? 'bg-purple-500/20 dark:bg-purple-500/25 text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-500/40 animate-pulse'
                                    : 'bg-slate-200/80 dark:bg-white/10 text-slate-600 dark:text-slate-300 border-purple-200 dark:border-purple-500/20'
                            }`}
                          >
                            {voiceStatus === 'speaking' ? (
                              <Volume2 className="w-4 h-4" />
                            ) : voiceStatus === 'muted' ? (
                              <MicOff className="w-4 h-4" />
                            ) : voiceStatus === 'listening' ? (
                              <AudioLines className="w-4 h-4" />
                            ) : (
                              <Mic className="w-4 h-4" />
                            )}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white">
                              {voiceStatusLabel[voiceStatus]}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono border ${
                                voiceStatus === 'listening'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/30'
                                  : voiceStatus === 'speaking'
                                    ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-500/30'
                                    : voiceStatus === 'thinking'
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-500/30'
                                      : 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-white/15'
                              }`}
                            >
                              {voiceStatus.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                            {liveTranscript
                              ? `"${liveTranscript}"`
                              : voiceStatus === 'listening'
                                ? 'Speak now in English or Roman Urdu...'
                                : voiceStatus === 'thinking'
                                  ? 'Getting response from Tauqeer AI...'
                                  : voiceStatus === 'speaking'
                                    ? 'Playing voice response...'
                                    : voiceStatus === 'muted'
                                      ? 'Click Unmute to resume speaking'
                                      : 'Use controls below or type a message'}
                          </p>
                        </div>
                      </div>

                      {/* Recognition language switcher */}
                      {speechInputAvailable && (
                        <div className="flex items-center rounded-lg border border-purple-200 dark:border-purple-500/30 bg-white/70 dark:bg-black/40 p-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleVoiceLangChange('en-US')}
                            className={`px-1.5 py-0.5 text-[10px] font-mono rounded-md transition-colors ${
                              voiceLang === 'en-US'
                                ? 'bg-purple-600 text-white'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                            title="Recognize English / Roman Urdu"
                          >
                            EN
                          </button>
                          <button
                            type="button"
                            onClick={() => handleVoiceLangChange('ur-PK')}
                            className={`px-1.5 py-0.5 text-[10px] font-mono rounded-md transition-colors ${
                              voiceLang === 'ur-PK'
                                ? 'bg-purple-600 text-white'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                            title="Recognize Urdu (Pakistan)"
                          >
                            UR
                          </button>
                        </div>
                      )}
                    </div>

                    {voiceNotice && (
                      <div className="text-[11px] leading-snug px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-200">
                        {voiceNotice}
                      </div>
                    )}

                    {/* Call Controls */}
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={toggleMute}
                        disabled={!speechInputAvailable}
                        className={`flex-1 py-2 px-2.5 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                          isMuted
                            ? 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-500/30'
                            : 'bg-white/80 dark:bg-white/[0.05] text-slate-700 dark:text-slate-200 border-purple-200 dark:border-purple-500/25 hover:bg-purple-100/70 dark:hover:bg-purple-500/15'
                        }`}
                      >
                        {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                        <span>{isMuted ? 'Unmute' : 'Mute'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={toggleSpeaker}
                        disabled={!speechOutputAvailable}
                        title={
                          speechOutputAvailable
                            ? isSpeakerOn
                              ? 'Mute voice replies'
                              : 'Unmute voice replies'
                            : 'Voice output unavailable in this browser'
                        }
                        className={`flex-1 py-2 px-2.5 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                          !isSpeakerOn || !speechOutputAvailable
                            ? 'bg-slate-200/70 dark:bg-white/[0.03] text-slate-500 dark:text-slate-400 border-slate-300 dark:border-white/10'
                            : 'bg-white/80 dark:bg-white/[0.05] text-purple-700 dark:text-purple-200 border-purple-200 dark:border-purple-500/25 hover:bg-purple-100/70 dark:hover:bg-purple-500/15'
                        }`}
                      >
                        {isSpeakerOn && speechOutputAvailable ? (
                          <Volume2 className="w-3.5 h-3.5" />
                        ) : (
                          <VolumeX className="w-3.5 h-3.5" />
                        )}
                        <span>{isSpeakerOn && speechOutputAvailable ? 'Voice On' : 'Voice Off'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={endCall}
                        className="py-2 px-3 rounded-xl text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-500/35 flex items-center justify-center gap-1.5 transition-all"
                      >
                        <PhoneOff className="w-3.5 h-3.5" />
                        <span>End Call</span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Quick Starter Suggestions (when chat is short) */}
            {messages.length <= 1 && !isCallActive && (
              <div className="px-4 pt-3 pb-1 border-b border-purple-200/80 dark:border-purple-500/10 bg-purple-50/50 dark:bg-black/30">
                <div className="text-[11px] font-mono text-purple-700 dark:text-purple-300/80 mb-2 flex items-center gap-1">
                  <MessageSquare className="w-3 h-3" />
                  <span>Suggested queries:</span>
                </div>
                <div className="flex flex-col gap-1.5 pb-2">
                  {quickPrompts.map((prompt, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => sendQuery(prompt)}
                      className="text-left text-xs px-3 py-1.5 rounded-xl bg-purple-100/70 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/20 text-slate-700 dark:text-slate-300 hover:text-purple-900 dark:hover:text-white hover:bg-purple-200/60 dark:hover:bg-purple-500/20 hover:border-purple-300 dark:hover:border-purple-400/40 transition-all duration-200"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Messages area */}
            <div 
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin scrollbar-thumb-purple-900/40 scrollbar-track-transparent"
            >
              {messages.map((msg) => (
                <div 
                  key={msg.id} 
                  className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`flex gap-2.5 max-w-[85%] ${msg.sender === 'user' ? 'flex-row-reverse' : ''}`}>
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-xs ${
                      msg.sender === 'user' 
                        ? 'bg-purple-600/20 dark:bg-purple-600/30 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-500/30' 
                        : 'bg-gradient-to-br from-purple-500/20 to-violet-700/20 dark:from-purple-500/30 dark:to-violet-700/30 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-500/30'
                    }`}>
                      {msg.sender === 'user' ? <User size={13} /> : <Bot size={13} />}
                    </div>
                    <div className={`p-3.5 rounded-2xl text-xs md:text-sm whitespace-pre-wrap leading-relaxed ${
                      msg.sender === 'user' 
                        ? 'bg-gradient-to-r from-purple-600 to-violet-600 text-white rounded-tr-none shadow-md shadow-purple-500/20 dark:shadow-purple-950/40' 
                        : 'bg-purple-50 dark:bg-white/[0.04] border border-purple-200 dark:border-purple-500/20 text-slate-800 dark:text-slate-200 rounded-tl-none shadow-sm'
                    }`}>
                      {msg.text}
                    </div>
                  </div>
                </div>
              ))}

              {isLoading && (
                <div className="flex justify-start">
                  <div className="flex gap-2.5 max-w-[80%] items-center">
                    <div className="w-7 h-7 rounded-lg bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-600 dark:text-purple-300 shrink-0">
                      <Bot size={13} />
                    </div>
                    <div className="px-4 py-3 rounded-2xl rounded-tl-none bg-purple-50 dark:bg-white/[0.04] border border-purple-200 dark:border-purple-500/20 flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 bg-purple-600 dark:bg-purple-400 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
                      <div className="w-1.5 h-1.5 bg-purple-600 dark:bg-purple-400 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
                      <div className="w-1.5 h-1.5 bg-purple-600 dark:bg-purple-400 rounded-full animate-bounce"></div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Input area */}
            <div className="p-3.5 border-t border-purple-200 dark:border-purple-500/20 bg-white/90 dark:bg-black/60">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                  placeholder="Ask in English ya Roman Urdu..."
                  disabled={isLoading}
                  className="flex-1 bg-slate-50 dark:bg-black/60 border border-purple-200 dark:border-purple-500/30 rounded-xl px-3.5 py-2.5 text-xs md:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-purple-500 dark:focus:border-purple-400 focus:ring-2 focus:ring-purple-500/20 transition-all disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={handleSendMessage}
                  disabled={isLoading || !inputValue.trim()}
                  className="bg-gradient-to-r from-purple-600 to-violet-600 hover:from-purple-500 hover:to-violet-500 text-white p-2.5 rounded-xl transition-all duration-300 disabled:opacity-40 disabled:hover:scale-100 hover:scale-105 active:scale-95 shadow-md shadow-purple-500/20 dark:shadow-purple-950/50 flex items-center justify-center"
                  aria-label="Send Message"
                >
                  <Send size={16} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3D-Styled Floating Trigger Icon */}
      <div className="relative group flex items-center">
        {/* Ambient Purple Glow */}
        <div className="absolute -inset-1 bg-gradient-to-r from-purple-600 via-fuchsia-600 to-indigo-600 rounded-full blur-md opacity-70 group-hover:opacity-100 group-hover:blur-lg transition-all duration-500 animate-pulse pointer-events-none" />

        {/* Hover Tooltip Pill */}
        {!isOpen && (
          <div className="hidden sm:flex items-center gap-1.5 absolute right-20 px-3.5 py-1.5 rounded-full bg-white/95 dark:bg-[#0d031c]/90 backdrop-blur-md border border-purple-200 dark:border-purple-500/30 text-xs font-mono text-purple-700 dark:text-purple-200 shadow-xl shadow-purple-500/10 dark:shadow-purple-950/50 pointer-events-none opacity-0 group-hover:opacity-100 -translate-x-2 group-hover:translate-x-0 transition-all duration-300 whitespace-nowrap">
            <Sparkles className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
            <span>Chat with AI</span>
          </div>
        )}

        {/* 3D Orb Button */}
        <button
          onClick={() => (isOpen ? handleCloseWidget() : setIsOpen(true))}
          className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-br from-purple-500 via-violet-600 to-indigo-800 p-[2px] shadow-[0_10px_35px_rgba(147,51,234,0.45),inset_0_1px_2px_rgba(255,255,255,0.4)] transition-all duration-300 hover:scale-105 active:scale-95 flex items-center justify-center cursor-pointer"
          aria-label={isOpen ? "Close AI Chat" : "Open AI Chat Assistant"}
        >
          <div className="w-full h-full rounded-full bg-gradient-to-br from-[#1a0836] via-[#0e0320] to-[#05000a] flex items-center justify-center relative overflow-hidden">
            {/* 3D Specular Highlight */}
            <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/20 to-transparent pointer-events-none" />

            <AnimatePresence mode="wait">
              {isOpen ? (
                <motion.div
                  key="close"
                  initial={{ rotate: -90, opacity: 0, scale: 0.7 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  exit={{ rotate: 90, opacity: 0, scale: 0.7 }}
                  transition={{ duration: 0.2 }}
                  className="text-purple-200 flex items-center justify-center"
                >
                  <X className="w-6 h-6" />
                </motion.div>
              ) : (
                <motion.div
                  key="sparkles"
                  initial={{ rotate: 90, opacity: 0, scale: 0.7 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  exit={{ rotate: -90, opacity: 0, scale: 0.7 }}
                  transition={{ duration: 0.2 }}
                  className="flex items-center justify-center text-purple-200 group-hover:text-white transition-colors"
                >
                  <Sparkles className="w-7 h-7 text-purple-300 drop-shadow-[0_0_8px_rgba(192,132,252,0.8)]" />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Live Online Ping Dot */}
            {!isOpen && (
              <span className="absolute top-1.5 right-1.5 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500 border-2 border-white dark:border-[#090314]"></span>
              </span>
            )}
          </div>
        </button>
      </div>
    </div>
  )
}
