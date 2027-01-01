"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import type { Session } from "next-auth"
import { signOut, useSession } from "next-auth/react"
import { useState } from "react"
import {
  Menu,
  X,
  Music,
  Trophy,
  ClipboardList,
  LogOut,
  User,
  Shield,
  UserPlus,
} from "lucide-react"
import { DonutLogo } from "./DonutLogo"
import { InviteFriendsModal } from "./InviteFriendsModal"
import { isAdmin } from "@/lib/admin"
import { resetAnalytics } from "@/lib/analytics"

interface NavbarProps {
  /** The session the server rendered with, shown until the browser loads its own */
  initialSession: Session | null
}

export function Navbar({ initialSession }: NavbarProps) {
  const pathname = usePathname()
  const { data, status } = useSession()
  const session = data ?? (status === "loading" ? initialSession : null)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isInviteOpen, setIsInviteOpen] = useState(false)

  const navItems = [
    { href: "/picks", label: "My Picks", icon: Music },
    { href: "/results", label: "Results", icon: ClipboardList },
    { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
    ...(isAdmin(session) || session?.user?.isPrivateViewer
      ? [{ href: "/admin", label: "Admin", icon: Shield }]
      : []),
  ]

  const isActive = (href: string) => pathname === href

  const handleSignOut = () => {
    resetAnalytics()
    signOut({ callbackUrl: "/" })
  }

  return (
    <>
      <header className="sticky top-0 z-50">
        {/* Carries the navbar on up past the top of the page, for when the
            page is pulled down. A sibling of the nav, not a child, so that
            its own blur works. */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-full h-screen bg-[#213a49]/75 backdrop-blur-xl backdrop-saturate-150"
        />
        <nav className="relative bg-[#213a49]/75 backdrop-blur-xl backdrop-saturate-150 border-b border-white/10 shadow-[0_8px_24px_-16px_rgb(4_12_18/0.9)]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between h-16">
              {/* Logo */}
              <Link
                href={session ? "/picks" : "/"}
                className="flex items-center space-x-2"
              >
                <DonutLogo size="md" />
                <span className="text-xl font-extrabold font-display text-white">
                  FantasyPhish
                </span>
              </Link>

              {/* Desktop Nav */}
              {session && (
                <div className="hidden md:flex items-center space-x-1">
                  {navItems.map((item) => {
                    const Icon = item.icon
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                          isActive(item.href)
                            ? "bg-[#c23a3a]/20 text-white ring-1 ring-inset ring-[#d64545]/35 [&_svg]:text-[#e86a6a]"
                            : "text-gray-300 hover:text-white hover:bg-white/[0.08]"
                        }`}
                      >
                        <Icon
                          aria-hidden="true"
                          className="h-4 w-4 flex-shrink-0"
                        />
                        <span>{item.label}</span>
                      </Link>
                    )
                  })}
                </div>
              )}

              {/* User Menu (Desktop) */}
              {session && (
                <div className="hidden md:flex items-center space-x-4">
                  <button
                    onClick={() => setIsInviteOpen(true)}
                    className="flex items-center space-x-2 px-3 py-2 rounded-lg text-sm font-medium text-gray-300 hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap"
                  >
                    <UserPlus
                      aria-hidden="true"
                      className="h-4 w-4 flex-shrink-0"
                    />
                    <span>Invite Friends</span>
                  </button>
                  <Link
                    href="/profile"
                    className="flex items-center space-x-2 px-3 py-2 rounded-lg text-sm font-medium text-gray-300 hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap"
                  >
                    <User
                      aria-hidden="true"
                      className="h-4 w-4 flex-shrink-0"
                    />
                    <span className="truncate max-w-[150px]">
                      {session.user.username}
                    </span>
                  </Link>
                  <button
                    onClick={handleSignOut}
                    className="flex items-center space-x-2 px-3 py-2 rounded-lg text-sm font-medium text-gray-300 hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap"
                  >
                    <LogOut
                      aria-hidden="true"
                      className="h-4 w-4 flex-shrink-0"
                    />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}

              {/* Mobile menu button */}
              {session && (
                <button
                  onClick={() => setIsMenuOpen(!isMenuOpen)}
                  aria-expanded={isMenuOpen}
                  aria-label={isMenuOpen ? "Close menu" : "Open menu"}
                  className="md:hidden p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/[0.08]"
                >
                  {isMenuOpen ? (
                    <X aria-hidden="true" className="h-6 w-6" />
                  ) : (
                    <Menu aria-hidden="true" className="h-6 w-6" />
                  )}
                </button>
              )}

              {/* Auth buttons (when not logged in) */}
              {!session && (
                <div className="flex items-center space-x-3">
                  <Link
                    href="/login"
                    className="px-4 py-2 text-sm font-medium text-gray-300 hover:text-white transition-colors"
                  >
                    Log In
                  </Link>
                  <Link
                    href="/register"
                    className="px-4 py-2 text-sm font-semibold bg-gradient-to-b from-[#d84848] to-[#b83434] hover:from-[#e25555] hover:to-[#c23a3a] text-white rounded-[10px] shadow-[inset_0_1px_0_rgb(255_255_255/0.22)] transition-colors"
                  >
                    Sign Up
                  </Link>
                </div>
              )}
            </div>
          </div>

          {/* Mobile menu */}
          {session && (
            <div
              className={`md:hidden absolute left-0 right-0 top-full border-t border-white/10 bg-[#213a49] shadow-2xl grid transition-all duration-300 ease-in-out ${
                isMenuOpen
                  ? "grid-rows-[1fr] opacity-100"
                  : "grid-rows-[0fr] opacity-0 pointer-events-none"
              }`}
            >
              <div className="overflow-hidden">
                <div className="px-4 py-3 space-y-1">
                  {navItems.map((item) => {
                    const Icon = item.icon
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setIsMenuOpen(false)}
                        className={`flex items-center space-x-3 px-4 py-3 rounded-lg text-sm font-medium transition-colors ${
                          isActive(item.href)
                            ? "bg-[#c23a3a]/20 text-white ring-1 ring-inset ring-[#d64545]/35 [&_svg]:text-[#e86a6a]"
                            : "text-gray-300 hover:text-white hover:bg-white/[0.08]"
                        }`}
                      >
                        <Icon aria-hidden="true" className="h-5 w-5" />
                        <span>{item.label}</span>
                      </Link>
                    )
                  })}
                  <div className="pt-3 mt-3 border-t border-white/10">
                    <button
                      onClick={() => {
                        setIsMenuOpen(false)
                        setIsInviteOpen(true)
                      }}
                      className="flex items-center space-x-3 w-full px-4 py-3 rounded-lg text-sm font-medium text-gray-300 hover:text-white hover:bg-white/[0.08] transition-colors"
                    >
                      <UserPlus aria-hidden="true" className="h-5 w-5" />
                      <span>Invite Friends</span>
                    </button>
                    <Link
                      href="/profile"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center space-x-3 px-4 py-3 rounded-lg text-sm font-medium text-gray-300 hover:text-white hover:bg-white/[0.08] transition-colors"
                    >
                      <User aria-hidden="true" className="h-5 w-5" />
                      <span>{session.user.username}</span>
                    </Link>
                    <button
                      onClick={handleSignOut}
                      className="flex items-center space-x-3 w-full px-4 py-3 rounded-lg text-sm font-medium text-gray-300 hover:text-white hover:bg-white/[0.08] transition-colors"
                    >
                      <LogOut aria-hidden="true" className="h-5 w-5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </nav>
      </header>
      {isInviteOpen && (
        <InviteFriendsModal onClose={() => setIsInviteOpen(false)} />
      )}
    </>
  )
}
