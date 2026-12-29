"use client";

import { useState, useMemo, useEffect } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { 
  Home, 
  MessageCircle, 
  Award, 
  Filter, 
  TrendingUp, 
  BookOpen,
  Bookmark,
  ChevronLeft, 
  ChevronRight,
  ChevronDown,
  ChevronUp,
  X,
  Hash,
  Pencil
} from "lucide-react";
import { BiSolidCategory } from "react-icons/bi";
import { PiUsersThreeDuotone } from "react-icons/pi";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Sheet, SheetContent, SheetClose } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import Link from "next/link";
import { CategoryCustomizeModal } from "./category-customize-modal";
import { useUser } from "@clerk/nextjs";
import { useClerk } from "@clerk/nextjs";
import { toast } from "sonner";

interface ForumSidebarProps {
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
  onCollapsedChange?: (collapsed: boolean) => void;
}

export function ForumSidebar({ 
  mobileOpen,
  onMobileOpenChange,
  onCollapsedChange
}: ForumSidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isMobile = useIsMobile();
  const [internalOpen, setInternalOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => {
    // Initialize collapsed state based on screen size (< lg = collapsed)
    if (typeof window !== "undefined") {
      return window.innerWidth < 1024; // lg breakpoint
    }
    return false;
  });
  const [isCustomizeModalOpen, setIsCustomizeModalOpen] = useState(false);
  const isSavedRoute = pathname === "/forum/saved-posts" || pathname === "/forum/saved-comments";
  const [savedExpanded, setSavedExpanded] = useState(isSavedRoute);

  useEffect(() => {
    if (isSavedRoute) setSavedExpanded(true);
  }, [isSavedRoute]);
  
  // Update collapsed state on resize
  useEffect(() => {
    const handleResize = () => {
      if (!isMobile) {
        setIsCollapsed(window.innerWidth < 1024);
      }
    };
    
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [isMobile]);

  // Notify parent of collapse state changes
  const handleCollapseToggle = () => {
    const newCollapsed = !isCollapsed;
    setIsCollapsed(newCollapsed);
    onCollapsedChange?.(newCollapsed);
  };

  // Notify parent of initial collapsed state
  useEffect(() => {
    if (!isMobile) {
      onCollapsedChange?.(isCollapsed);
    }
  }, [isCollapsed, isMobile, onCollapsedChange]);

  // Use controlled state if provided, otherwise use internal state
  const isOpen = mobileOpen !== undefined ? mobileOpen : internalOpen;
  const setIsOpen = onMobileOpenChange || setInternalOpen;

  // Fetch categories
  const { data: categoriesData, isLoading: isLoadingCategories } = useQuery({
    queryKey: ["forum-categories"],
    queryFn: async () => {
      const response = await fetch("/api/forum/categories");
      if (!response.ok) return { categories: [] };
      return response.json();
    },
  });

  const { isSignedIn } = useUser();

  // Check if user has saved posts or comments (invalidated by bookmark hooks so Saved appears after save)
  const { data: bookmarksData } = useQuery({
    queryKey: ["forum-bookmarks-count"],
    queryFn: async () => {
      const response = await fetch("/api/forum/bookmarks?page=1&limit=1");
      if (!response.ok) return { pagination: { total: 0 } };
      return response.json();
    },
    enabled: isSignedIn,
    staleTime: 60 * 1000,
  });

  const { data: replyBookmarksData } = useQuery({
    queryKey: ["forum-reply-bookmarks-count"],
    queryFn: async () => {
      const response = await fetch("/api/forum/replies/bookmarks?page=1&limit=1");
      if (!response.ok) return { pagination: { total: 0 } };
      return response.json();
    },
    enabled: isSignedIn,
    staleTime: 60 * 1000,
  });

  const hasSavedPosts = (bookmarksData?.pagination?.total || 0) > 0;
  const hasSavedComments = (replyBookmarksData?.pagination?.total || 0) > 0;
  const hasSaved = hasSavedPosts || hasSavedComments;

  // Fetch user's category preferences
  const { data: preferencesData } = useQuery({
    queryKey: ["forum-category-preferences"],
    queryFn: async () => {
      const response = await fetch("/api/forum/categories/preferences");
      if (!response.ok) return { categoryIds: [] };
      return response.json();
    },
  });

  // Fetch trending topics
  const { data: trendingData } = useQuery({
    queryKey: ["forum-trending"],
    queryFn: async () => {
      const response = await fetch("/api/forum/trending?limit=10&days=7");
      if (!response.ok) return { topics: [] };
      return response.json();
    },
    staleTime: 1000 * 60 * 15, // Cache for 15 minutes
  });

  const allCategories = categoriesData?.categories || [];
  const selectedCategoryIds = preferencesData?.categoryIds || [];
  
  // Filter categories based on user preferences
  // If no preferences set (empty array), show all categories
  const categories = selectedCategoryIds.length === 0
    ? allCategories
    : allCategories.filter((cat: any) => selectedCategoryIds.includes(cat.id));
  const activeCategory = searchParams.get("category");
  
  // Check if we're on the exact forum home page with no filters
  // Home should only be active when on /forum with no category and not on /forum/filter
  const isOnForumRoute = pathname === "/forum" || pathname === "/forum/";
  const isNotFilterPage = pathname !== "/forum/filter";
  const isForumHome = isOnForumRoute && !activeCategory && isNotFilterPage;
  
  // "All Categories" is active when no category is selected (but Home takes precedence if on exact home)
  const isAllCategoriesActive = !activeCategory && !isForumHome;

  // On mobile, always show expanded sidebar (not collapsed)
  const shouldShowCollapsed = isCollapsed && !isMobile;

  const getCategoryColor = (color?: string | null) => {
    if (!color) return "bg-blue-500/20 text-blue-700 dark:text-blue-400";
    
    // Vibrant color mapping inspired by badge colors
    const colorMap: Record<string, string> = {
      "#3B82F6": "bg-blue-500/20 text-blue-700 dark:text-blue-400 border-blue-500/30",
      "#10B981": "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
      "#F59E0B": "bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30",
      "#EF4444": "bg-red-500/20 text-red-700 dark:text-red-400 border-red-500/30",
      "#8B5CF6": "bg-violet-500/20 text-violet-700 dark:text-violet-400 border-violet-500/30",
      "#EC4899": "bg-pink-500/20 text-pink-700 dark:text-pink-400 border-pink-500/30",
      "#06B6D4": "bg-cyan-500/20 text-cyan-700 dark:text-cyan-400 border-cyan-500/30",
      "#84CC16": "bg-lime-500/20 text-lime-700 dark:text-lime-400 border-lime-500/30",
      "#F97316": "bg-orange-500/20 text-orange-700 dark:text-orange-400 border-orange-500/30",
      "#A855F7": "bg-purple-500/20 text-purple-700 dark:text-purple-400 border-purple-500/30",
    };
    
    return colorMap[color] || `bg-[${color}]/20 text-[${color}] border-[${color}]/30`;
  };

  const [categoriesExpanded, setCategoriesExpanded] = useState(false);
  const visibleCategories = categoriesExpanded ? categories : categories.slice(0, 10);
  const hasMoreCategories = categories.length > 10;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-background">
      {/* Mobile Close Button - Fixed */}
      {isMobile && (
        <div className="p-4 border-b flex items-center justify-between flex-shrink-0">
          <h2 className="font-semibold text-lg">Forum</h2>
          <SheetClose asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8">
              <X className="h-4 w-4" />
            </Button>
          </SheetClose>
        </div>
      )}
      
      {/* Collapse Button - Desktop only - Fixed */}
      {!isMobile && (
        <div className={cn(
          "p-2 border-b flex items-center transition-all flex-shrink-0",
          shouldShowCollapsed ? "justify-center" : "justify-end"
        )}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={cn(
                  "h-8 w-8",
                  shouldShowCollapsed && "mx-auto"
                )}
                onClick={handleCollapseToggle}
              >
                {shouldShowCollapsed ? (
                  <ChevronRight className="h-4 w-4" />
                ) : (
                  <ChevronLeft className="h-4 w-4" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              {shouldShowCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            </TooltipContent>
          </Tooltip>
        </div>
      )}

      {/* Scrollable Content */}
      <ScrollArea className="flex-1 min-h-0 overflow-hidden">
        {/* Navigation Links */}
        <div className={cn(
          "border-b transition-all",
          shouldShowCollapsed ? "p-2 space-y-1" : "p-4 space-y-2"
        )}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={isForumHome ? "secondary" : "ghost"}
                className={cn(
                  "w-full transition-all cursor-pointer",
                  shouldShowCollapsed ? "justify-center p-2" : "justify-start gap-3"
                )}
                onClick={() => {
                  router.push("/forum");
                  if (isMobile) setIsOpen(false);
                }}
              >
                <Home className="h-4 w-4" />
                {!shouldShowCollapsed && <span>Home</span>}
              </Button>
            </TooltipTrigger>
            {shouldShowCollapsed && (
              <TooltipContent side="right">
                <span>Home</span>
              </TooltipContent>
            )}
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={pathname === "/forum/popular" ? "secondary" : "ghost"}
                className={cn(
                  "w-full transition-all cursor-pointer",
                  shouldShowCollapsed ? "justify-center p-2" : "justify-start gap-3"
                )}
                onClick={() => {
                  router.push("/forum/popular");
                  if (isMobile) setIsOpen(false);
                }}
              >
                <TrendingUp className="h-4 w-4" />
                {!shouldShowCollapsed && <span>Popular</span>}
              </Button>
            </TooltipTrigger>
            {shouldShowCollapsed && (
              <TooltipContent side="right">
                <span>Popular</span>
              </TooltipContent>
            )}
          </Tooltip>

          {isSignedIn && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={pathname === "/forum/my-posts" ? "secondary" : "ghost"}
                  className={cn(
                    "w-full transition-all cursor-pointer",
                    shouldShowCollapsed ? "justify-center p-2" : "justify-start gap-3"
                  )}
                  onClick={() => {
                    router.push("/forum/my-posts");
                    if (isMobile) setIsOpen(false);
                  }}
                >
                  <Pencil className="h-4 w-4" />
                  {!shouldShowCollapsed && <span>My Posts</span>}
                </Button>
              </TooltipTrigger>
              {shouldShowCollapsed && (
                <TooltipContent side="right">
                  <span>My Posts</span>
                </TooltipContent>
              )}
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={pathname === "/forum/users" ? "secondary" : "ghost"}
                className={cn(
                  "w-full transition-all cursor-pointer",
                  shouldShowCollapsed ? "justify-center p-2" : "justify-start gap-3"
                )}
                onClick={() => {
                  router.push("/forum/users");
                  if (isMobile) setIsOpen(false);
                }}
              >
                <PiUsersThreeDuotone className="h-4 w-4" />
                {!shouldShowCollapsed && <span>Users</span>}
              </Button>
            </TooltipTrigger>
            {shouldShowCollapsed && (
              <TooltipContent side="right">
                <span>Users</span>
              </TooltipContent>
            )}
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                className={cn(
                  "w-full transition-all cursor-pointer",
                  shouldShowCollapsed ? "justify-center p-2" : "justify-start gap-3"
                )}
                onClick={() => {
                  router.push("/forum/badges");
                  if (isMobile) setIsOpen(false);
                }}
              >
                <Award className="h-4 w-4" />
                {!shouldShowCollapsed && <span>Badges</span>}
              </Button>
            </TooltipTrigger>
            {shouldShowCollapsed && (
              <TooltipContent side="right">
                <span>Badges</span>
              </TooltipContent>
            )}
          </Tooltip>

          {/* Saved - Collapsible section with Saved Posts and Saved Comments */}
          {isSignedIn && hasSaved && (
            <Collapsible open={savedExpanded} onOpenChange={setSavedExpanded}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <CollapsibleTrigger asChild>
                    <Button
                      variant="ghost"
                      className={cn(
                        "w-full transition-all cursor-pointer",
                        shouldShowCollapsed ? "justify-center p-2" : "justify-start gap-3"
                      )}
                    >
                      <Bookmark className="h-4 w-4" />
                      {!shouldShowCollapsed && (
                        <>
                          <span>Saved</span>
                          {savedExpanded ? (
                            <ChevronUp className="h-4 w-4 ml-auto" />
                          ) : (
                            <ChevronDown className="h-4 w-4 ml-auto" />
                          )}
                        </>
                      )}
                    </Button>
                  </CollapsibleTrigger>
                </TooltipTrigger>
                {shouldShowCollapsed && (
                  <TooltipContent side="right">
                    <span>Saved</span>
                  </TooltipContent>
                )}
              </Tooltip>
              {!shouldShowCollapsed && (
                <CollapsibleContent>
                  <div className="pl-7 space-y-1 mt-1">
                    {hasSavedPosts && (
                      <Button
                        variant={pathname === "/forum/saved-posts" ? "secondary" : "ghost"}
                        className={cn(
                          "w-full justify-start gap-3 text-sm",
                          pathname === "/forum/saved-posts" && "bg-accent"
                        )}
                        onClick={() => {
                          router.push("/forum/saved-posts");
                          if (isMobile) setIsOpen(false);
                        }}
                      >
                        <span>Saved Posts</span>
                      </Button>
                    )}
                    {hasSavedComments && (
                      <Button
                        variant={pathname === "/forum/saved-comments" ? "secondary" : "ghost"}
                        className={cn(
                          "w-full justify-start gap-3 text-sm",
                          pathname === "/forum/saved-comments" && "bg-accent"
                        )}
                        onClick={() => {
                          router.push("/forum/saved-comments");
                          if (isMobile) setIsOpen(false);
                        }}
                      >
                        <span>Saved Comments</span>
                      </Button>
                    )}
                  </div>
                </CollapsibleContent>
              )}
            </Collapsible>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                className={cn(
                  "w-full transition-all cursor-pointer",
                  shouldShowCollapsed ? "justify-center p-2" : "justify-start gap-3"
                )}
                onClick={() => {
                  // TODO: Navigate to blog page
                  if (isMobile) setIsOpen(false);
                }}
              >
                <BookOpen className="h-4 w-4" />
                {!shouldShowCollapsed && <span>Blog</span>}
              </Button>
            </TooltipTrigger>
            {shouldShowCollapsed && (
              <TooltipContent side="right">
                <span>Blog</span>
              </TooltipContent>
            )}
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={pathname === "/forum/filter" ? "secondary" : "ghost"}
                className={cn(
                  "w-full transition-all cursor-pointer",
                  shouldShowCollapsed ? "justify-center p-2" : "justify-start gap-3"
                )}
                onClick={() => {
                  router.push("/forum/filter");
                  if (isMobile) setIsOpen(false);
                }}
              >
                <Filter className="h-4 w-4" />
                {!shouldShowCollapsed && <span>Filter</span>}
              </Button>
            </TooltipTrigger>
            {shouldShowCollapsed && (
              <TooltipContent side="right">
                <span>Filter</span>
              </TooltipContent>
            )}
          </Tooltip>
        </div>

        {/* Categories */}
        <div className={cn("border-b", shouldShowCollapsed ? "p-2" : "p-4")}>
          {!shouldShowCollapsed && (
            <div className="mb-3 flex flex-row justify-between items-center">
              <h3 className="text-sm font-semibold text-muted-foreground">Categories</h3>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 cursor-pointer"
                onClick={() => {
                  if (!isSignedIn) {
                    toast.info("Sign in to customize categories.");
                    if (openSignIn) {
                      openSignIn({
                        afterSignInUrl: typeof window !== "undefined" ? window.location.href : undefined,
                      });
                    }
                    return;
                  }
                  setIsCustomizeModalOpen(true);
                }}
                disabled={!isSignedIn}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
          {isLoadingCategories ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className={cn("w-full", shouldShowCollapsed ? "h-8 w-8 mx-auto" : "h-8")} />
              ))}
            </div>
          ) : categories.length > 0 ? (
            <div className="space-y-2">
              {shouldShowCollapsed ? (
                <>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant={!activeCategory ? "secondary" : "ghost"}
                        size="icon"
                        className={cn(
                          "w-full transition-all cursor-pointer",
                          shouldShowCollapsed ? "justify-center p-2" : "justify-start gap-3"
                        )}
                        onClick={() => {
                          const params = new URLSearchParams(searchParams.toString());
                          params.delete("category");
                          router.push(`/forum?${params.toString()}`);
                          if (isMobile) setIsOpen(false);
                        }}
                      >
                        <BiSolidCategory className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="right">
                      <span>All Categories</span>
                    </TooltipContent>
                  </Tooltip>
                  {visibleCategories.map((category: any) => (
                    <Tooltip key={category.id}>
                      <TooltipTrigger asChild>
                        <Button
                          variant={activeCategory === category.slug ? "secondary" : "ghost"}
                          size="icon"
                          className={cn(
                            "w-full transition-all cursor-pointer",
                            shouldShowCollapsed ? "justify-center p-2" : "justify-start gap-3"
                          )}
                          onClick={() => {
                            const params = new URLSearchParams(searchParams.toString());
                            params.set("category", category.slug);
                            router.push(`/forum?${params.toString()}`);
                            if (isMobile) setIsOpen(false);
                          }}
                        >
                          {category.icon ? (
                            <span className="text-base">{category.icon}</span>
                          ) : (
                            <BiSolidCategory className="h-4 w-4" />
                          )}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="right">
                        <span>{category.name}</span>
                      </TooltipContent>
                    </Tooltip>
                  ))}
                </>
              ) : (
                <>
                  <Button
                    variant={isAllCategoriesActive ? "secondary" : "ghost"}
                    className="w-full justify-start text-sm px-2 cursor-pointer"
                    onClick={() => {
                      const params = new URLSearchParams(searchParams.toString());
                      params.delete("category");
                      router.push(`/forum?${params.toString()}`);
                      if (isMobile) setIsOpen(false);
                    }}
                  >
                    All Categories
                  </Button>
                  {visibleCategories.map((category: any) => (
                    <Button
                      key={category.id}
                      variant={activeCategory === category.slug ? "secondary" : "ghost"}
                      className={cn(
                        "w-full justify-start text-sm px-2 relative cursor-pointer",
                        activeCategory === category.slug && category.color && "border-l-4"
                      )}
                      style={activeCategory === category.slug && category.color ? {
                        borderLeftColor: category.color,
                        borderLeftWidth: "4px",
                      } : undefined}
                      onClick={() => {
                        const params = new URLSearchParams(searchParams.toString());
                        params.set("category", category.slug);
                        router.push(`/forum?${params.toString()}`);
                        if (isMobile) setIsOpen(false);
                      }}
                    >
                      <div className="flex items-center gap-2 w-full">
                        {category.icon && <span className="text-base">{category.icon}</span>}
                        <span className="flex-1 text-left">{category.name}</span>
                      </div>
                    </Button>
                  ))}
                  {hasMoreCategories && (
                    <Button
                      variant="ghost"
                      className="w-full justify-start text-sm text-muted-foreground px-2 cursor-pointer"
                      onClick={() => setCategoriesExpanded(!categoriesExpanded)}
                    >
                      {categoriesExpanded ? (
                        <>
                          <ChevronUp className="h-4 w-4" />
                          <span>Show Less</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-4 w-4" />
                          <span>Show {categories.length - 10} More</span>
                        </>
                      )}
                    </Button>
                  )}
                </>
              )}
            </div>
          ) : (
            !shouldShowCollapsed && <p className="text-sm text-muted-foreground">No categories yet</p>
          )}
        </div>

        {/* Trending Topics */}
        {!shouldShowCollapsed && (
          <div className="p-4 border-b">
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp className="h-4 w-4 text-muted-foreground" />
              <h3 className="text-sm font-semibold">Trending</h3>
            </div>
            {trendingData?.topics && trendingData.topics.length > 0 ? (
              <div className="space-y-2">
                {trendingData.topics.map((topic: any, index: number) => (
                  <Link
                    key={topic.id || index}
                    href={`/forum?tag=${encodeURIComponent(topic.tag)}`}
                    className="block text-sm text-muted-foreground hover:text-foreground transition-colors"
                    onClick={() => isMobile && setIsOpen(false)}
                  >
                    <div className="flex items-center gap-2">
                      <Hash className="h-3 w-3" />
                      <span>{topic.tag}</span>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No trending topics</p>
            )}
          </div>
        )}
      </ScrollArea>
    </div>
  );

  if (isMobile) {
    return (
      <>
        <CategoryCustomizeModal
          open={isCustomizeModalOpen}
          onOpenChange={setIsCustomizeModalOpen}
        />
        <Sheet open={isOpen} onOpenChange={setIsOpen}>
          <SheetContent side="left" className="w-[280px] p-0 [&>button]:hidden">
            {sidebarContent}
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <>
      <CategoryCustomizeModal
        open={isCustomizeModalOpen}
        onOpenChange={setIsCustomizeModalOpen}
      />
      <aside
        className={cn(
          "border-r bg-background transition-all duration-300 flex-shrink-0 h-screen fixed top-0 left-0 z-20",
          shouldShowCollapsed ? "w-16" : "w-64"
        )}
        style={{ top: '65px', height: 'calc(100vh - 65px)' }}
      >
        {sidebarContent}
      </aside>
    </>
  );
}

