import { PageHeader } from "@/components/common/AppShell"
import { BlockUI } from "@/components/common/BlockUI"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useAuth } from "@/features/auth/hooks/useAuth"
import { ChangePasswordForm } from "@/features/profile/components/ChangePasswordForm"
import { PreferencesForm } from "@/features/profile/components/PreferencesForm"
import { ProfileForm } from "@/features/profile/components/ProfileForm"
import { usePreferences } from "@/features/profile/hooks/usePreferences"

/**
 * One page for the account and the travel profile behind it.
 *
 * Three tabs in a left-aligned column — profile, preferences, security — and no
 * navigation of its own beyond them: the app sidebar is the only navigation, and
 * plan 04's `/settings` route was removed at stage 2 because it described this
 * same page twice.
 *
 * ## Why tabs rather than one stacked column
 *
 * The three sections have nothing to say to each other: nobody sets a home
 * airport and a new password in the same visit. Stacked, the preferences form —
 * eleven fields, by far the longest — sat between the two short ones and pushed
 * the security section off the screen. Tabs make each visit one decision, and
 * each section is short enough that no tab needs its own scrollbar.
 *
 * **Each panel is one `Card`, and the section's heading lives in its
 * `CardHeader` rather than in a `FieldLegend`.** With the card supplying the
 * heading, a legend inside it would be the same title twice; the forms keep
 * `FieldGroup` for the field list, which is what §10.1 actually requires.
 *
 * The **preferences** section is the one that reaches past this screen: the
 * document it edits is injected into the agent's system prompt on every turn, so
 * a save here changes the next answer with nothing else to send. `usePreferences`
 * therefore runs on mount rather than on tab activation — the query is cheap and
 * a tab that pauses to load reads as a slow tab.
 *
 * Verifying an email address is deliberately *not* repeated here. The banner
 * above every authenticated page already carries that action, and a second
 * button firing the same three-an-hour mutation would only be a second way to
 * exhaust it.
 */
export default function ProfilePage() {
  const { user } = useAuth()
  const preferences = usePreferences()

  return (
    <>
      <PageHeader title="Profile" />

      <div className="min-h-0 flex-1 scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent overflow-y-auto p-4 hover:scrollbar-thumb-muted-foreground/50 sm:p-6">
        <Tabs defaultValue="profile" className="max-w-xl gap-4">
          <TabsList>
            <TabsTrigger value="profile">Profile</TabsTrigger>
            <TabsTrigger value="preferences">Preferences</TabsTrigger>
            <TabsTrigger value="security">Security</TabsTrigger>
          </TabsList>

          <TabsContent value="profile">
            {user === null ? <ProfileSkeleton /> : <ProfileForm user={user} />}
          </TabsContent>

          <TabsContent value="preferences">
            <BlockUI query={preferences} skeleton={<PreferencesSkeleton />}>
              {(data) => <PreferencesForm preferences={data} />}
            </BlockUI>
          </TabsContent>

          <TabsContent value="security">
            <ChangePasswordForm />
          </TabsContent>
        </Tabs>
      </div>
    </>
  )
}

function ProfileSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-full" />
    </div>
  )
}

function PreferencesSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-5 w-40" />
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="flex flex-col gap-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  )
}
