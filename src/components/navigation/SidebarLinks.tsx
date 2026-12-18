import { useI18n } from "@/lib/locales/client";
import NavGroup from "./NavGroup";
import NavLink from "./NavLink";
import { NavbarLinkConfig } from "./SidebarConfig";
import styles from "./SidebarLinks.module.css";

export const SidebarLinks = () => {
    const t = useI18n();

    return (
        <div className={styles.sidebarNavigation}>
            <ul className="flex-column w-100 px-2" style={{ marginTop: '1rem' }} aria-label="Sidebar navigation">
                {NavbarLinkConfig.map((item) => {
                    if ('links' in item) {
                        return (
                            <NavGroup
                                key={item.key}
                                // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
                                title={(t as Function)(`sidebar.links.${item.key}.group`)}
                                item={item}
                            />
                        );
                    } else {
                        return (
                            <NavLink
                                key={item.key}
                                // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
                                text={(t as Function)(`sidebar.links.${item.key}`)}
                                item={item}
                                level={1} />
                        );
                    }
                })}
            </ul>
        </div>
    );
}
